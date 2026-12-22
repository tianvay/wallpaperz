// city.js: Westminster round the tower, built from OpenStreetMap (data © OpenStreetMap contributors, ODbL; converted by
// tools/osm/westminster.py into data/westminster.bin + .json). Everything lives in the Westminster frame WEST: origin at
// the Elizabeth Tower, turned so the palace's river front (7° east of north) runs along local -z; the river lies to +x.
// The real river edge, streets, pavements, parks, trees and every building with its roof shape come from the map; the
// Palace of Westminster gets buttresses, parapets and pinnacles, and its iconic parts (Victoria Tower, Central Tower), the
// bridges and the London Eye are built here by hand to their real dimensions.
import { THREE, mergeGeometries, P, mix, makeRng, GLSL_NOISE, scene, camera, rad, Q } from './base.js';
import { Reflector } from './lib/Reflector.js';
import { M, boxMat, tex } from './tower.js';
import { mergeVertices } from './lib/BufferGeometryUtils.js';
import { makeTimetable, startLive } from './trains.js';

const META = await (await fetch('data/westminster.json')).json();
const BIN = await (await fetch('data/westminster.bin')).arrayBuffer();

export const WEST = new THREE.Group(); WEST.rotation.y = -META.theta * rad; scene.add(WEST);
export const RIVER = { y: META.water - 0.6 };
const BRIDGE_ROADS = [];   // the road decks of the bridges, for the traffic (the map's streets stop at each bridge)
export const live = { lampMats: [], windowMats: [], flood: [], eye: null, traffic: null, routes: null, boats: [], water: null, flag: null };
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
        vec3 v = normalize(cameraPosition - vW);
        d *= 1.0 - 0.9 * smoothstep(0.35, 0.85, v.y);   // looking steeply down (the plan view), the waves barely bend the mirror: no shimmering shards of the banks
        vec4 uv = vUv; uv.xy += d * uv.w;
        vec3 refl = texture2DProj(tDiffuse, uv).rgb; float fres = 0.25 + 0.7 * pow(1.0 - max(v.y, 0.0), 3.0);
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
  // the Shard's red beacon (the tower itself is built by hand further down)
  const red = new THREE.Mesh(new THREE.SphereGeometry(2.5, 8, 6), new THREE.MeshBasicMaterial({ color: P.red, transparent: true, opacity: 0 }));
  const SH = (META.landmarks || {})['The Shard'];
  if (SH) { red.position.set(SH.x, (SH.h || 306) + 2, SH.z); WEST.add(red); } else { red.position.set(2630, 308, -420); scene.add(red); }
  live.shardLight = red;
  // 22 Bishopsgate, the City's tallest tower (278 m, PLP Architecture, 2020). Its body is built below; on floors 58–61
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

// 22 Bishopsgate's body, built by hand from its six mapped parts (research_b22: PLP, City of London report 16/01150,
// skyscrapercenter, photos): the spine to 278 m, the ring round it to 260 m, the north tip to 220 m, the south-east block
// to 212 m, the podium wing; a flush curtain wall of storey-high units (≈ 1.5 × 4.15 m) in clear silver-blue glass with
// the thin red line at every floor, two floors of dark plant louvres under each step; on Bishopsgate the double-height
// colonnade of round columns under stacked canopies (8 and 17 m), the glass art box, Beleschenko's coloured canopies, the
// uplit cornice; red aviation lights on the summit. Faces shared with a taller part are left to the taller one.
{
  const BG = (META.landmarks || {})['22 Bishopsgate Tower'];
  if (BG && BG.parts) {
    const glass = towerGlass(mix(P.text, P.sky, 0.25), { mull: 1.5, floor: 4.15, lit: 0.62, fin: 0.03, mullCol: mix(P.text, P.sky, 0.3), stripe: mix(P.red, P.pink, 0.35) });
    glass.metalness = 0.45; glass.roughness = 0.2;
    const lv = (() => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 8; const g = cv.getContext('2d'); g.fillStyle = '#6a7088'; g.fillRect(0, 0, 64, 8); g.fillStyle = '#2c3142'; for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 4, 8); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const louvre = new THREE.MeshStandardMaterial({ map: lv, color: 0xffffff, roughness: 0.6, metalness: 0.4 });
    const roofM = new THREE.MeshStandardMaterial({ color: mix(P.o0, P.s0, 0.5), roughness: 0.8 });
    const parts = BG.parts.slice().sort((a, b) => b.h - a.h);
    const onEdge = (P2, x, z) => { for (let i = 0; i < P2.length; i++) { const [ax, az] = P2[i], [bx, bz] = P2[(i + 1) % P2.length], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); if (Math.hypot(ax + dx * t - x, az + dz * t - z) < 0.4) return true; } return false; };
    const inside = (P2, x, z) => { let c = false; for (let i = 0, j = P2.length - 1; i < P2.length; j = i++) { const [xi, zi] = P2[i], [xj, zj] = P2[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const G = { glass: [[], [], []], louvre: [[], [], []] };
    const quad = (k, a, b2, y0, y1, u0, u1, nx, nz) => {
      const [pos, uv, nor] = G[k];
      for (const [p, u, y] of [[a, u0, y0], [b2, u1, y0], [b2, u1, y1], [a, u0, y0], [b2, u1, y1], [a, u0, y1]]) { pos.push(p[0], y, p[1]); uv.push(u, y / (k === 'glass' ? 49.8 : 1)); nor.push(nx, 0, nz); }
    };
    const caps = [];
    for (const [pi, pt] of parts.entries()) {
      const pts = pt.pts, n = pts.length, cx = pts.reduce((a, q) => a + q[0], 0) / n, cz = pts.reduce((a, q) => a + q[1], 0) / n;
      let area = 0; for (let i = 0; i < n; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n]; area += ax * bz - bx * az; }
      const ccw = area > 0;
      let run = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b2 = pts[(i + 1) % n], L = Math.hypot(b2[0] - a[0], b2[1] - a[1]); if (L < 0.2) continue;
        let nx = (b2[1] - a[1]) / L, nz = -(b2[0] - a[0]) / L; if (!ccw) { nx = -nx; nz = -nz; }
        const mx = (a[0] + b2[0]) / 2, mz = (a[1] + b2[1]) / 2;
        // a face shared with a taller part, or standing inside one, is that part's business
        if (parts.slice(0, pi).some((q) => q.h > pt.h && (onEdge(q.pts, mx, mz) || inside(q.pts, mx + nx * 0.5, mz + nz * 0.5)))) { run += L; continue; }
        const A = a, B = b2;
        const top = pt.h, lou = pt.h < 270 && pt.h > 100 ? top - 8.3 : top;
        // winding: the quad must face out (nx, nz)
        const cross = (B[0] - A[0]) * nz - (B[1] - A[1]) * nx;
        const [p0, p1] = cross > 0 ? [A, B] : [B, A];
        const [u0, u1] = cross > 0 ? [run / 45, (run + L) / 45] : [(run + L) / 45, run / 45];
        quad('glass', p0, p1, pt.mh, lou, u0, u1, nx, nz);
        if (lou < top) quad('louvre', p0, p1, lou, top, u0 * 45 / 1.2, u1 * 45 / 1.2, nx, nz);
        run += L;
      }
      const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
      const cg = new THREE.ShapeGeometry(sh); cg.rotateX(-Math.PI / 2); cg.translate(0, pt.h, 0); caps.push(cg);
    }
    for (const [k, mat] of [['glass', glass], ['louvre', louvre]]) {
      const [pos, uv, nor] = G[k]; if (!pos.length) continue;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; WEST.add(m);
    }
    const cm = new THREE.Mesh(mergeGeometries(caps.map((g) => strip(g))), roofM); cm.receiveShadow = true; WEST.add(cm);
    // the open glass frame on the summit: the skin runs on 7 m above the roof of the spine as a screen of glass fins on a
    // steel frame, open to the sky (b2203, b2204)
    { const sp = parts.find((q) => q.h > 270), fb = new Build(), H0 = sp.h, H1 = sp.h + 7;
      const scr = new THREE.MeshStandardMaterial({ color: mix(P.text, P.sky, 0.3), roughness: 0.15, metalness: 0.5, transparent: true, opacity: 0.45, side: THREE.DoubleSide, emissive: mix(P.yellow, P.text, 0.6), emissiveIntensity: 0 });
      scr.userData.k = 0.25; live.windowMats.push(scr);
      const n = sp.pts.length;
      for (let i = 0; i < n; i++) { const [ax, az] = sp.pts[i], [bx, bz] = sp.pts[(i + 1) % n], L = Math.hypot(bx - ax, bz - az), ry = Math.atan2(-(bz - az), bx - ax);
        fb.box(M.steel, 0.5, H1 - H0, 0.5, ax, H0, az);
        const pg = new THREE.PlaneGeometry(L, H1 - H0 - 0.6); pg.translate(L / 2, (H1 - H0) / 2, 0); pg.rotateY(ry); pg.translate(ax, H0, az); fb.add(scr, pg);
        const rim = new THREE.BoxGeometry(L, 0.6, 0.5); rim.translate(L / 2, 0.3, 0); rim.rotateY(ry); rim.translate(ax, H1 - 0.6, az); fb.add(M.steel, rim);
        for (let t = 3; t < L - 1; t += 3) fb.box(M.steel, 0.15, H1 - H0, 0.15, ax + (bx - ax) * t / L, H0, az + (bz - az) * t / L); }
      fb.done(WEST); }
    // the base on Bishopsgate (the faces looking west): round columns of the double-height colonnade, canopies at 8 and
    // 17 m, the uplit cornice over them, the glass art box, the coloured glass canopies over the doors
    const b = new Build(), ring = parts.find((q) => q.h > 255 && q.h < 270 && q.mh === 0) || parts[1];
    const conc = boxMat({ color: mix(P.text, P.o2, 0.3), rough: 0.8 });
    const cornice = boxMat({ color: mix(P.text, P.peach, 0.15), rough: 0.7 }); live.flood.push([cornice, 0.9]);
    const colours = [P.blue, P.yellow, P.peach, P.red, P.green].map((c) => new THREE.MeshStandardMaterial({ color: c, transparent: true, opacity: 0.75, emissive: c, emissiveIntensity: 0, roughness: 0.2 }));
    for (const m of colours) { m.userData.k = 0.5; live.windowMats.push(m); }
    let ci = 0;
    for (const pt of [ring, parts.find((q) => q.h === 278)]) {
      const pts = pt.pts, n = pts.length;
      let area = 0; for (let i = 0; i < n; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n]; area += ax * bz - bx * az; }
      for (let i = 0; i < n; i++) {
        const a = pts[i], c = pts[(i + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 6) continue;
        let nx = (c[1] - a[1]) / L, nz = -(c[0] - a[0]) / L; if (area < 0) { nx = -nx; nz = -nz; }
        if (nx > -0.55) continue;   // Bishopsgate lies to the west
        const ry = Math.atan2(nx, nz), ux = (c[0] - a[0]) / L, uz = (c[1] - a[1]) / L;
        for (let s = 2.5; s < L - 1; s += 7.5) b.cyl(conc, 0.62, 0.62, 16.6, a[0] + ux * s + nx * 3.2, 0, a[1] + uz * s + nz * 3.2, 14);
        for (const [y, dpt, th] of [[8.0, 4.6, 0.6], [17.0, 6.0, 0.9]]) { const g = new THREE.BoxGeometry(L, th, dpt); g.translate(0, th / 2, dpt / 2); g.rotateY(ry - Math.PI / 2 + Math.PI / 2); b.add(y > 10 ? cornice : conc, g, (a[0] + c[0]) / 2, y, (a[1] + c[1]) / 2, 0); }
        if (L > 15 && ci < 3) {
          // the art box: a black-framed glass box from the first floor to the third, and coloured canopy panes by the door
          const g = new THREE.BoxGeometry(10, 8, 3.4); g.translate(0, 4, 1.7); g.rotateY(ry); b.add(M.window, g, (a[0] + c[0]) / 2, 8.6, (a[1] + c[1]) / 2);
          for (let k = 0; k < 6; k++) { const pg = new THREE.BoxGeometry(1.5, 0.05, 2.4); pg.translate(-4.5 + k * 1.6, 0, 1.4); pg.rotateY(ry); b.add(colours[k % 5], pg, a[0] + ux * (L * 0.25) , 4.6, a[1] + uz * (L * 0.25)); }
          ci++;
        }
      }
    }
    b.done(WEST);
    // red aviation lights on the summit corners and the shoulders
    const red = new THREE.MeshBasicMaterial({ color: P.red, transparent: true, opacity: 0.0 });
    for (const pt of parts.filter((q) => q.h > 200)) {
      const pts = pt.pts; const step = Math.max(1, Math.floor(pts.length / 4));
      for (let i = 0; i < pts.length; i += step) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.6, 6, 4), red); m.position.set(pts[i][0], pt.h + 0.8, pts[i][1]); WEST.add(m); }
    }
    live.b22red = red;
  }
}

function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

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
// a curtain wall: thin metal mullions every `mull` metres, an opaque spandrel band at each floor slab, reflective glass;
// at night the office floors glow evenly (brighter under the ceiling), whole office blocks of 6–12 m left dark here and
// there. Far off the grid fades to its mean instead of shimmering. opts: { mull, floor, mullCol, lit (share of offices on) }
function towerGlass(col, opts = {}) {
  const { mull = 1.5, floor = 4.2, lit = 0.6, mullCol = mix(P.text, P.o2, 0.3), fin = 0.07, hfin = 0, stripe = null, detail = null, dSize = [6, 8.3] } = opts;   // detail: a generated facade texture laid over the grid, dSize metres a tile   // stripe: a thin coloured line on every floor line   // fin: the mullions' share of a bay (vertical louvres: wide); hfin: horizontal brise-soleil blades per metre
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.18, metalness: 0.6 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.night = cityU.night; sh.uniforms.mullCol = { value: mullCol };
    if (detail) { detail.wrapS = detail.wrapT = THREE.RepeatWrapping; sh.uniforms.detailMap = { value: detail }; }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW2; varying vec3 vN2;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW2 = (modelMatrix * vec4(position, 1.0)).xyz; vN2 = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW2; varying vec3 vN2; uniform float night; uniform vec3 mullCol;' + (detail ? '\nuniform sampler2D detailMap;' : ''))
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float side = step(abs(vN2.y), 0.7);
        vec2 g = vec2(abs(vN2.x) > abs(vN2.z) ? vW2.z : vW2.x, vW2.y) / vec2(${mull.toFixed(2)}, ${floor.toFixed(2)});
        vec2 f = fract(g), id = floor(g), fw = fwidth(g), aa = clamp(1.0 - fw * 2.5, 0.0, 1.0);
        // the spandrel at the floor slab (0.9 m of the floor's height) and the mullions, both faded out far off
        float sp = 0.9 / ${floor.toFixed(2)};
        float slab = mix(sp, smoothstep(0.0, fw.y, f.y) * (1.0 - smoothstep(sp - fw.y, sp, f.y)), aa.y);
        float mu = mix(${fin.toFixed(2)}, 1.0 - smoothstep(${(fin / 2).toFixed(3)}, ${(fin / 2).toFixed(3)} + 0.03 + fw.x, min(f.x, 1.0 - f.x)), aa.x);
        ${hfin ? `{ float hb = vW2.y * ${hfin.toFixed(2)}, hw = fwidth(hb); float bl = mix(0.3, 1.0 - smoothstep(0.0, 0.3 + hw, abs(fract(hb) - 0.5) * 2.0 - 0.4), clamp(1.0 - hw * 2.0, 0.0, 1.0)); mu = max(mu, bl * 0.8); }` : ''}
        ${detail ? `{ vec3 dt = texture2D(detailMap, vec2(abs(vN2.x) > abs(vN2.z) ? vW2.z : vW2.x, vW2.y) / vec2(${dSize[0].toFixed(2)}, ${dSize[1].toFixed(2)})).rgb; diffuseColor.rgb *= mix(vec3(1.0), dt * 1.8, 0.6 * side); }` : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45, slab * side);
        ${stripe ? `{ float st = (1.0 - smoothstep(0.0, fw.y * 1.2 + 0.008, abs(f.y - sp - 0.01))) * aa.y; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${stripe.r.toFixed(3)}, ${stripe.g.toFixed(3)}, ${stripe.b.toFixed(3)}), st * 0.9 * side); }` : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb, mullCol, mu * ${fin > 0.2 ? '0.85' : '0.55'} * side);
        // the offices: blocks of 4–8 mullion bays per floor, most of them lit
        float blk = floor(id.x / (4.0 + 4.0 * step(0.5, fract(id.y * 0.37)))), h = fract(sin(dot(vec2(blk, id.y), vec2(12.9898, 78.233))) * 43758.5453);
        float on = mix(${lit.toFixed(2)} * 0.6, mix(0.16, 1.0, step(1.0 - ${lit.toFixed(2)}, h)), aa.y) * (0.8 + 0.25 * fract(h * 7.3));
        float ceil_ = mix(0.75, 0.55 + 0.6 * smoothstep(sp, 1.0, f.y), aa.y);
        totalEmissiveRadiance += vec3(1.0, 0.84, 0.62) * on * ceil_ * (1.0 - slab) * (1.0 - mu * 0.8) * night * 0.38 * side;
        diffuseColor.rgb *= 1.0 - 0.6 * night * side; }`);   // after dark the glass goes dark and the offices light it
  };
  // each set of options compiles its own program (three.js would otherwise share the first one: same function source)
  const key = 'tg' + JSON.stringify([mull, floor, lit, fin, hfin, mullCol.getHex(), stripe && stripe.getHex(), detail && detail.uuid, dSize]);
  m.customProgramCacheKey = () => key;
  return m;
}

// ---------------------------------------------------------------------------------------------- the Palace of Westminster
// Barry and Pugin, 1840–1870, built by hand from research_palace (Wikipedia, Historic England 1226284, Thornbury's Old
// and New London 1878, OpenStreetMap's parts, photos). The map keeps the inner ranges round the courts; built here are
// what one sees: the river front of 35 bays (hexagonal buttresses with statues and crocketed pinnacles, a four-light
// window per storey, the sovereigns' arms in the bands between, a pierced parapet with an angel's niche over each bay,
// the steep cast-iron roofs with their cresting, flèches and chimneys), the two oriel towers of the centre, the Speaker's
// (north) and the Lord Chancellor's (south) pavilions 11 m forward with their corner turrets, the north and south
// returns, Westminster Hall (1097, Herland's roof of 1393) with its twin-towered north gable, the Victoria Tower and the
// Central Tower. All in the Westminster frame: x towards the river, z south; the river front stands at x = 54.4.
const winTex = (tr, emit) => {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256; const g = cv.getContext('2d');
  g.fillStyle = emit ? '#000' : '#c9b08c'; g.fillRect(0, 0, 128, 256);
  const lw = 128 / 4, rows = tr + 1, rh = 256 / rows;
  for (let i = 0; i < 4; i++) for (let r = 0; r < rows; r++) {
    const x = i * lw + 4, y = r * rh + 5, w = lw - 8, h = rh - 9;
    g.fillStyle = emit ? `rgba(255,${200 + (r * 13 + i * 7) % 40},${130 + (i * 23) % 50},1)` : (r === 0 ? '#46506e' : '#525d7e');
    g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + 6); g.quadraticCurveTo(x, y, x + w / 2, y); g.quadraticCurveTo(x + w, y, x + w, y + 6); g.lineTo(x + w, y + h); g.closePath(); g.fill();
    if (!emit) { g.strokeStyle = 'rgba(160,170,200,0.35)'; g.lineWidth = 1; for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x, y + h * k / 4); g.lineTo(x + w, y + h * k / 4); g.stroke(); } }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
};
const winMats = {};
const winMat = (tr, on) => {
  const key = tr + (on ? 'a' : 'b');
  if (!winMats[key]) {
    const m = new THREE.MeshStandardMaterial({ map: winTex(tr, false), emissiveMap: winTex(tr, true), emissive: mix(P.yellow, P.peach, 0.4), emissiveIntensity: 0, roughness: 0.35, metalness: 0.2 });
    m.userData.k = on ? 0.95 : 0.03; live.windowMats.push(m); winMats[key] = m;
  }
  return winMats[key];
};
// the pierced parapet: quatrefoils in squares, cut out of a band; the cresting on the iron ridges: fleurs on a rail
const cut = (draw, w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); draw(g); const t = new THREE.CanvasTexture(cv); t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
const parTex = cut((g) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 64); g.globalCompositeOperation = 'destination-out';
  for (const cx of [32, 96]) { for (const [dx, dy] of [[-9, 0], [9, 0], [0, -9], [0, 9]]) { g.beginPath(); g.arc(cx + dx, 34 + dy, 9.5, 0, 7); g.fill(); } }
}, 128, 64);
const parM = new THREE.MeshStandardMaterial({ color: mix(P.text, P.rose, 0.45).lerp(P.yellow, 0.1), alphaMap: parTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
parM.onBeforeCompile = (sh) => { sh.uniforms.night = cityU.night; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float night;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * night * 0.3;'); };
const crestTex = cut((g) => {
  g.fillStyle = '#fff'; g.fillRect(0, 54, 64, 10);
  for (const cx of [16, 48]) { g.fillRect(cx - 2, 18, 4, 40); g.beginPath(); g.arc(cx, 16, 7, 0, 7); g.fill(); g.beginPath(); g.arc(cx - 8, 30, 5, 0, 7); g.arc(cx + 8, 30, 5, 0, 7); g.fill(); }
  g.fillRect(0, 40, 64, 3);
}, 64, 64);
const crestM = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.blue, 0.25), alphaMap: crestTex, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.45 });
// plain lancets (their shapes carry no 0..1 UVs): dark glass, softly lit after dark
const glowWinM = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.blue, 0.2), roughness: 0.35, metalness: 0.2, emissive: mix(P.yellow, P.peach, 0.45), emissiveIntensity: 0 });
glowWinM.userData.k = 0.45; live.windowMats.push(glowWinM);
const winMat2 = () => glowWinM;
const vParM = parM;
{
  const stoneCol = mix(P.text, P.rose, 0.45).lerp(P.yellow, 0.1);
  const PS = boxMat({ map: tex('pal_stone'), tile: [5.6, 6.2], color: stoneCol, bump: 0.05 });          // panelled walls
  const PA = boxMat({ map: tex('ashlar'), tile: [3.2, 3.2], color: stoneCol.clone().multiplyScalar(1.03), bump: 0.03 });   // mouldings, pinnacles
  const PR = boxMat({ map: tex('pal_roof'), tile: [3.6, 3.6], color: mix(P.text, P.blue, 0.3).lerp(P.o2, 0.25), rough: 0.5, metal: 0.3, bump: 0.03 });
  const lead = boxMat({ map: tex('stp_lead'), tile: [3.0, 3.0], color: mix(P.text, P.o1, 0.45), rough: 0.6, metal: 0.25, bump: 0.02 });
  const statueM = boxMat({ map: tex('ashlar'), tile: [1.5, 1.5], color: stoneCol.clone().multiplyScalar(0.85), bump: 0.02 });
  live.flood.push([PS, 0.34], [PA, 0.34], [statueM, 0.3]);
  // four-light windows (cusped heads, stone mullions, transoms) on a canvas; a few lit after dark
  const bandPlane = (mat, L, h, rep) => { const g = new THREE.PlaneGeometry(L, h); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep); g.translate(L / 2, h / 2, 0); return g; };

  const b = new Build();
  const rng = makeRng(77);
  // a face: x along it from 0 to L, y up, z out of the wall (0 = the wall's plane); placed at o = [x, z], turned by ry
  // (ry = PI/2: the face looks to +x and runs towards -z). opts: but (buttress positions; their ends are the corners),
  // rows ([sill, height, transoms]), H (cornice), pin (pinnacle tops), skip (x ranges without bays: the oriels)
  function face(o, ry, L, opts) {
    const { rows = [[1.5, 2.3, 0], [6.0, 4.4, 2], [12.8, 3.6, 1]], H = 21, pin = 28.2, bands = [4.9, 11.4, 17.3], niches = true, turretEnds = false } = opts;
    let but = opts.but; if (!but) { const n = Math.max(1, Math.round(L / (opts.bay || 5.6))); but = []; for (let i = 0; i <= n; i++) but.push(L * i / n); }
    const put = (mat, g, x, y, z) => { g.translate(x, y, z); b.add(mat, g, o[0], 0, o[1], ry); };
    const box = (mat, w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); put(mat, g, x, y, z); };
    // plinth, string courses, the cornice
    box(PA, L, 1.1, 0.5, L / 2, 0, 0.2);
    for (const y of bands) box(PA, L, 0.28, 0.32, L / 2, y, 0.14);
    box(PA, L, 0.55, 0.5, L / 2, H - 0.55, 0.2);
    // the pierced parapet with its coping, both faces
    const pg = bandPlane(parM, L, 1.45, L / 2.8); put(parM, pg, 0, H, 0.05);
    box(PA, L, 0.25, 0.55, L / 2, H + 1.45, 0.05);
    for (let i = 0; i + 1 < but.length; i++) {
      const u0 = but[i], u1 = but[i + 1], w = u1 - u0, c = (u0 + u1) / 2;
      if (opts.skip && opts.skip.some(([a, z]) => c > a && c < z)) continue;
      if (w < 2.2) continue;
      const ww = Math.min(2.3, w * 0.42);
      for (const [sill, h, tr] of rows) {
        const lit = rng() < 0.22;
        const wg = new THREE.PlaneGeometry(ww, h); wg.translate(0, h / 2, 0); put(winMat(tr, lit), wg, c, sill, 0.02);
        // reveal, mullions, transoms, hood mould with its drops
        box(PA, 0.16, h, 0.3, c - ww / 2 - 0.08, sill, 0.12); box(PA, 0.16, h, 0.3, c + ww / 2 + 0.08, sill, 0.12);
        box(PA, ww + 0.32, 0.16, 0.34, c, sill - 0.16, 0.14);
        for (let k = 1; k < 4; k++) box(PA, 0.09, h, 0.12, c - ww / 2 + ww * k / 4, sill, 0.07);
        for (let k = 1; k <= tr; k++) box(PA, ww, 0.1, 0.12, c, sill + h * k / (tr + 1), 0.07);
        box(PA, ww + 0.7, 0.2, 0.36, c, sill + h + 0.12, 0.16);
        box(PA, 0.16, 0.5, 0.3, c - ww / 2 - 0.27, sill + h - 0.3, 0.16); box(PA, 0.16, 0.5, 0.3, c + ww / 2 + 0.27, sill + h - 0.3, 0.16);
      }
      // the sovereigns' arms in the band over the principal floor: three shields, the middle one gilt
      for (const [k, y] of [[0, bands[1] - 0.1], [1, bands[2] - 1.0]]) for (let s = -1; s <= 1; s++) {
        const g = new THREE.CylinderGeometry(0.34, 0.34, 0.12, 6); g.rotateX(Math.PI / 2); put(s || k ? PA : M.gold, g, c + s * 0.95, y + 0.55, 0.12);
      }
      // the angel's niche over the bay: a small gabled tabernacle rising through the parapet, a gilt shield in it
      if (niches) {
        box(PA, 0.95, 1.9, 0.45, c, H + 0.2, 0.18);
        const gb = new THREE.ConeGeometry(0.7, 1.1, 4); gb.rotateY(Math.PI / 4); gb.scale(1, 1, 0.5); gb.translate(0, 0.55, 0); put(PA, gb, c, H + 2.1, 0.18);
        const sh = new THREE.BoxGeometry(0.34, 0.42, 0.06); put(M.gold, sh, c, H + 1.0, 0.43);
        for (const s of [-1, 1]) { const cn = new THREE.ConeGeometry(0.12, 0.9, 4); put(PA, cn, c + s * 0.62, H + 2.1, 0.12); }
      }
    }
    // the buttresses: hexagonal shafts with statues in niches, crocketed pinnacles above the parapet
    for (let i = 0; i < but.length; i++) {
      const u = but[i], end = i === 0 || i === but.length - 1;
      if (end && turretEnds) continue;
      const r = end ? 0.85 : 0.58, top = H + 1.7;
      const sg = new THREE.CylinderGeometry(r, r, top, 6); sg.rotateY(Math.PI / 6); sg.translate(0, top / 2, 0); put(PS, sg, u, 0, r * 0.55);
      for (const y of [bands[0] + 0.5, bands[1] + 1.4]) {
        const st = new THREE.CylinderGeometry(0.14, 0.2, 1.55, 6); st.translate(0, 0.78, 0); put(statueM, st, u, y, r * 0.55 + r * 0.82);
        const hd = new THREE.SphereGeometry(0.13, 6, 4); put(statueM, hd, u, y + 1.68, r * 0.55 + r * 0.82);
        const cnp = new THREE.ConeGeometry(0.3, 0.9, 6); put(PA, cnp, u, y + 2.25, r * 0.55 + r * 0.8);
      }
      const pt = pin - top, sh2 = new THREE.CylinderGeometry(r * 0.75, r * 0.85, pt * 0.32, 6); sh2.translate(0, pt * 0.16, 0); put(PA, sh2, u, top, r * 0.55);
      const sp = new THREE.ConeGeometry(r * 0.8, pt * 0.62, 6); sp.translate(0, pt * 0.32 + pt * 0.31, 0); put(PA, sp, u, top, r * 0.55);
      for (let k = 1; k <= 3; k++) for (let s = 0; s < 3; s++) {   // crockets up the spirelet
        const a = s * 2.094 + k, t = k / 4, rr = r * 0.8 * (1 - t) + 0.08;
        const cr = new THREE.ConeGeometry(0.11, 0.3, 4); cr.rotateZ(-0.9); cr.rotateY(a); cr.translate(Math.cos(a) * rr, top + pt * 0.32 + pt * 0.62 * t, Math.sin(a) * rr + r * 0.55); put(PA, cr, u, 0, 0);
      }
      const fn = new THREE.SphereGeometry(0.12, 6, 4); put(PA, fn, u, pin + 0.02, r * 0.55);
    }
  }
  // a steep iron roof along x or z, with cresting on the ridge
  function roofX(x0, x1, zc, d, y, rise, crest = true) {
    ridgeX(b, PR, x0, x1, d, y, rise, zc);
    if (crest) { const g = bandPlane(crestM, x1 - x0, 0.9, (x1 - x0) / 1.3); b.add(crestM, g, x0, y + rise - 0.05, zc); }
  }
  function roofZ(z0, z1, xc, d, y, rise, crest = true) {
    ridgeZ(b, PR, z0, z1, d, y, rise, xc);
    if (crest) { const g = bandPlane(crestM, z1 - z0, 0.9, (z1 - z0) / 1.3); b.add(crestM, g, xc, y + rise - 0.05, z1, Math.PI / 2); }
  }
  // an octagonal corner turret, its crocketed cap and a gilt vane
  function turret(x, z, r, h, cap) {
    b.cyl(PA, r, r, h, x, 0, z, 8, Math.PI / 8);
    b.cyl(PA, r + 0.22, r + 0.22, 0.4, x, h - 1.4, z, 8, Math.PI / 8);
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + Math.PI / 8, g = new THREE.PlaneGeometry(0.28, 1.0); g.translate(0, 0.5, r + 0.02); g.rotateY(a); b.add(M.window, g, x, h - 3.2, z); }
    const c = new THREE.ConeGeometry(r * 1.02, cap, 8); c.rotateY(Math.PI / 8); c.translate(0, h + cap / 2, 0); b.add(PA, c, x, 0, z);
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, cr = new THREE.ConeGeometry(0.12, 0.35, 4); cr.rotateZ(-0.9); cr.rotateY(-a); b.add(PA, cr, x + Math.cos(a) * r * 0.55, h + cap * 0.45, z + Math.sin(a) * r * 0.55); }
    b.add(M.gold, new THREE.SphereGeometry(0.16, 6, 4), x, h + cap + 0.1, z);
    b.cyl(M.iron, 0.04, 0.04, 1.1, x, h + cap + 0.2, z, 4);
  }

  // ---- the river front: 206 m of wings and centre between the pavilions, its buttresses as the map has them
  const FX = 54.4, BZ = [248.4, 243.8, 238.6, 233.0, 227.8, 222.6, 217.2, 211.9, 206.7, 201.4, 196.1, 190.7, 185.2,
    176.4, 170.6, 165.1, 159.5, 153.7, 148.1, 142.3, 136.8, 131.3, 125.4, 120.0, 114.3, 106.0, 100.5, 95.6, 90.0, 84.5, 79.2, 73.9, 68.6, 63.3, 57.9, 52.6, 47.1, 42.4];
  const RD = 11.4, RH = 21;
  b.box(PS, RD, RH, 248.4 - 42.4, FX - RD / 2, 0, (248.4 + 42.4) / 2);
  face([FX, 248.4], Math.PI / 2, 206, { but: BZ.map((z) => 248.4 - z), skip: [[63.2, 72.2], [134.1, 142.6]],
    pin: 28.2 });
  // the centre between the oriel towers stands a little higher, its pinnacles to 29.5 m (OSM)
  roofZ(42.6, 105.8, FX - RD / 2 - 0.2, RD - 0.6, RH - 0.3, 6.6);
  roofZ(114.7, 176.3, FX - RD / 2 - 0.2, RD - 0.6, RH - 0.3, 7.4);
  roofZ(185.4, 248.2, FX - RD / 2 - 0.2, RD - 0.6, RH - 0.3, 6.6);
  // flèches (louvred iron ventilators) and stone chimney stacks along the ridges
  for (const z of [62, 92, 128, 162, 198, 232]) {
    const x = FX - RD / 2 - 0.2, y = RH - 0.3 + 6.6;
    b.cyl(M.iron, 0.75, 0.75, 2.2, x, y - 0.4, z, 6);
    for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3, g = new THREE.BoxGeometry(0.9, 0.08, 0.06); g.translate(0, 0, 0.78); g.rotateY(a); for (const yy of [0.4, 0.8, 1.2, 1.6]) { const gg = g.clone(); b.add(M.dark, gg, x, y - 0.4 + yy, z); } }
    const c = new THREE.ConeGeometry(0.85, 3.4, 6); c.translate(0, 1.7, 0); b.add(PR, c, x, y + 1.8, z);
    b.add(M.gold, new THREE.SphereGeometry(0.14, 6, 4), x, y + 5.3, z);
  }
  for (const z of [50, 77, 100, 120, 145, 170, 190, 214, 240]) {
    const x = FX - RD + 2.2;
    b.box(PA, 1.4, 5.2, 2.6, x, RH + 1.5, z);
    for (const dz of [-0.75, 0, 0.75]) b.cyl(PA, 0.24, 0.24, 0.7, x, RH + 6.7, z + dz, 8);
  }
  // the two oriel towers of the centre: a bay window over two storeys on the river face, corner turrets, iron pyramids
  for (const [z0, z1] of [[105.8, 114.6], [176.3, 185.2]]) {
    const zc = (z0 + z1) / 2, w = z1 - z0, x0 = 43.8, TH = 31.5;
    b.box(PS, FX - x0, TH, w, (FX + x0) / 2, 0, zc);
    face([FX, z1], Math.PI / 2, w, { but: [0, w], rows: [[1.5, 2.3, 0], [6.0, 4.4, 2], [12.8, 3.6, 1], [19.2, 3.8, 1], [24.6, 3.4, 1]], bands: [4.9, 11.4, 17.3, 23.4], H: TH, pin: TH, turretEnds: true, niches: false });
    // the oriel: a canted bay of three lights' widths, from the principal floor up through two storeys
    const ow = 4.2, od = 1.4;
    b.box(PS, od, 13.6, ow, FX + od / 2, 5.4, zc);
    for (const [sill, h] of [[6.2, 4.6], [12.9, 4.4]]) {
      const wg = new THREE.PlaneGeometry(ow - 0.8, h); wg.translate(0, h / 2, 0); b.add(winMat(1, rng() < 0.4), wg, FX + od + 0.02, sill, zc, Math.PI / 2);
      for (let k = 1; k < 4; k++) b.box(PA, 0.12, h, 0.1, FX + od + 0.05, sill, zc - (ow - 0.8) / 2 + (ow - 0.8) * k / 4);
    }
    const corb = new THREE.ConeGeometry(ow * 0.72, 2.6, 4); corb.rotateY(Math.PI / 4); corb.rotateZ(Math.PI); corb.scale(od / ow * 1.4, 1, 1); b.add(PA, corb, FX + od / 2, 4.1, zc);
    b.box(PA, od + 0.4, 0.8, ow + 0.4, FX + od / 2, 19.0, zc);
    for (const [x, z] of [[x0, z0], [x0, z1], [FX, z0], [FX, z1]]) turret(x + (x > 50 ? 0.4 : -0.4), z + (z === z0 ? -0.4 : 0.4), 0.95, TH + 1.6, 4.0);
    pyramidRoof(b, PR, (FX + x0) / 2, TH, zc, FX - x0 - 0.8, w - 0.8, 4.6);
    b.add(M.gold, new THREE.SphereGeometry(0.3, 8, 6), (FX + x0) / 2, TH + 4.7, zc);
    b.cyl(M.iron, 0.05, 0.05, 2.4, (FX + x0) / 2, TH + 4.9, zc, 4);
  }

  // ---- the pavilions: two towers (to 30.5 m, iron pyramids to 33, turrets to 36 m) linked by a lower range at 23 m
  for (const [za, zb, side] of [[12.3, 42.4, -1], [248.2, 278.2, 1]]) {
    const x0 = 43.0, x1 = za < 100 ? 66.1 : 65.6, T = 30.5;
    const t1 = [za, za + 8.9], t2 = [zb - 8.9, zb];
    for (const [z0, z1] of [t1, t2]) {
      const zc = (z0 + z1) / 2, w = z1 - z0;
      b.box(PS, x1 - x0, T, w, (x0 + x1) / 2, 0, zc);
      face([x1, z1], Math.PI / 2, w, { but: [0, w], rows: [[1.5, 2.3, 0], [6.0, 4.4, 2], [12.8, 3.6, 1], [19.2, 3.8, 1], [24.6, 3.4, 1]], bands: [4.9, 11.4, 17.3, 23.4], H: T, pin: T, turretEnds: true, niches: false });
      pyramidRoof(b, PR, (x0 + x1) / 2 + 4, T, zc, (x1 - x0) - 9, w - 0.6, 3.6);
      for (const [x, z] of [[x1 - 8.9, z0], [x1 - 8.9, z1], [x1, z0], [x1, z1]]) turret(x + (x > x1 - 1 ? 0.3 : 0), z + (z === z0 ? -0.3 : 0.3), 0.95, T + 1.6, 3.9);
    }
    const lz0 = t1[1], lz1 = t2[0];
    b.box(PS, x1 - x0, 23, lz1 - lz0, (x0 + x1) / 2, 0, (lz0 + lz1) / 2);
    face([x1 - 0.6, lz1], Math.PI / 2, lz1 - lz0, { bay: 4.1, H: 21.5, pin: 26.5 });
    roofZ(lz0, lz1, x1 - 6, 11.0, 21.4, 4.6);
    // the outer end (north face of the Speaker's House, south face of the Chancellor's): bays to the corner
    const zo = side < 0 ? za : zb;
    face(side < 0 ? [x1, zo] : [x0, zo], side < 0 ? Math.PI : 0, x1 - x0, { bay: 5.0, H: T, pin: T + 2, rows: [[1.5, 2.3, 0], [6.0, 4.4, 2], [12.8, 3.6, 1], [19.2, 3.8, 1], [24.6, 3.4, 1]], bands: [4.9, 11.4, 17.3, 23.4], niches: false });
    // and its river-side flank towards the front of the wings
    const zf = side < 0 ? zb : za;
    face(side < 0 ? [FX, zf] : [x1, zf], side < 0 ? 0 : Math.PI, x1 - FX, { but: [0, x1 - FX], H: T, pin: T, turretEnds: true, niches: false, rows: [[6.0, 4.4, 2], [12.8, 3.6, 1], [19.2, 3.8, 1]] });
  }

  // ---- the north return on Bridge Street (to the Elizabeth Tower) and the south return on Victoria Tower Gardens
  b.box(PS, 42.8, RH, 9.0, (0.2 + 43) / 2, 0, 13.1 + 4.5);
  face([43, 13.1], Math.PI, 42.8, { bay: 5.6 });
  roofX(0.2, 43, 17.6, 8.6, RH - 0.3, 5.4);
  b.box(PS, 31.7, RH, 7.9, (11.3 + 43) / 2, 0, 276.9 - 3.95);
  face([11.3, 276.9], 0, 31.7, { bay: 5.6 });
  roofX(11.3, 43, 273.0, 7.6, RH - 0.3, 5.0);

  // ---- Westminster Hall: 73 m long, its walls to 14 m, the lead roof to 28 m, buttresses on 11.5 m centres; the north
  // front a crocketed gable over the great window between two square battlemented towers (22 m); a louvre on the ridge
  {
    const g = new THREE.Group(); g.position.set(-42.0, 0, 55.6); g.rotation.y = -0.058; WEST.add(g);
    const h = new Build(), W = 24.6, Lh = 80.0, E = 14, R = 28;
    h.box(PA, W, E, Lh - 2, 0, 0, 2 + (Lh - 2) / 2);
    ridgeZ(h, lead, 2.4, Lh - 0.2, W + 0.8, E, R - E, 0);
    // the louvre lantern on the ridge
    h.cyl(lead, 1.6, 1.6, 2.8, 0, R - 0.6, Lh / 2, 6); h.add(lead, new THREE.ConeGeometry(1.9, 4.2, 6).translate(0, 2.1, 0), 0, R + 2.2, Lh / 2); h.add(M.gold, new THREE.SphereGeometry(0.22, 6, 4), 0, R + 6.5, Lh / 2);
    // buttresses down the sides with pinnacles, high traceried windows between
    for (let z = 10; z < Lh - 4; z += 11.5) for (const s of [-1, 1]) {
      h.box(PA, 1.4, E + 1.2, 1.6, s * (W / 2 + 0.7), 0, z);
      pinnacle(h, s * (W / 2 + 0.7), E + 1.2, z, 0.55, 3.4, PA);
      win(h, 3.0, 6.4, s * (W / 2 + 0.03), 6.5, z + 5.75, s * Math.PI / 2, winMat2());
    }
    h.box(PA, W + 0.6, 0.5, Lh - 2, 0, E - 0.5, 2 + (Lh - 2) / 2);
    // the north front: gable wall, great window, porch, the two towers
    const gs = new THREE.Shape(); gs.moveTo(-W / 2, 0); gs.lineTo(W / 2, 0); gs.lineTo(W / 2, E); gs.lineTo(0, R + 0.6); gs.lineTo(-W / 2, E); gs.closePath();
    const gg = new THREE.ExtrudeGeometry(gs, { depth: 1.2, bevelEnabled: false }); gg.translate(0, 0, 1.2); h.add(PS, gg);
    win(h, 10.5, 15.5, 0, 8.0, 1.18, Math.PI, winMat2());
    for (let k = -3; k <= 3; k++) if (k) h.box(PA, 0.22, 13.5, 0.25, k * 1.4, 8.0, 1.12);
    for (const y of [12.5, 17.0]) h.box(PA, 9.6, 0.2, 0.25, 0, y, 1.12);
    const door = lancet(4.2, 7.0); door.rotateY(Math.PI); door.translate(0, 0, 1.16); h.add(M.dark, door);
    h.box(PA, 6.2, 0.6, 1.0, 0, 7.4, 0.7);
    for (const [cx, cz, cw, cd, th] of [[-10.9, 3.4, 8.6, 8.4, 22], [10.9, 4.6, 8.0, 7.2, 27]]) {
      h.box(PS, cw, th, cd, cx, 0, cz);
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; for (let k = -2; k <= 2; k++) { const gm = new THREE.BoxGeometry(0.9, 1.1, 0.5); gm.translate(k * (cw / 5), th + 0.55, cd / 2 - 0.25); gm.rotateY(a); h.add(PA, gm, cx, 0, cz); } }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) pinnacle(h, cx + sx * (cw / 2 - 0.4), th, cz + sz * (cd / 2 - 0.4), 0.42, 3.2, PA);
      for (const y of [5, 11, 16.5]) win(h, 1.3, 3.0, cx, y, cz - cd / 2 - 0.03, Math.PI, winMat2());
    }
    pinnacle(h, 0, R + 0.4, 1.8, 0.6, 4.2, PA);
    h.done(g);
    live.flood.push([lead, 0.05]);
  }
  // ---- St Stephen's Hall (on the site of the medieval chapel of the Commons) and St Stephen's Porch, the public way in from
  // Old Palace Yard (OSM ways 367642699, 367642700 and their parts): the hall 28 × 13.5 m, walls to 20 m between
  // buttresses with crocketed pinnacles to 29 m, tall traceried windows, a steep iron roof to 28 m; the porch in front of it
  // and of Westminster Hall's south end, its west front a great pointed arch under a huge window between two square
  // towers whose iron pyramids rise from 24 to 34 m, a gabled niche turret on the apex
  {
    const s = new Build(), X0 = -34.5, X1 = -6.2, Z0 = 137.6, Z1 = 151.0, HW = 20;
    s.box(PS, X1 - X0, HW, Z1 - Z0, (X0 + X1) / 2, 0, (Z0 + Z1) / 2);
    roofX(X0, X1, (Z0 + Z1) / 2, Z1 - Z0 + 0.6, HW - 0.3, 8.3);
    for (const [z, sgn] of [[Z0, -1], [Z1, 1]]) {
      s.box(PA, X1 - X0, 0.5, 0.4, (X0 + X1) / 2, HW - 0.6, z + sgn * 0.2);
      for (let x = X0 + 1.0; x < X1; x += 5.55) { s.box(PA, 1.3, HW + 1.0, 1.3, x, 0, z + sgn * 0.65); pinnacle(s, x, HW + 1.0, z + sgn * 0.65, 0.5, 8.0, PA); }
      for (let x = X0 + 3.8; x < X1 - 1; x += 5.55) { win(s, 3.2, 8.5, x, 9.0, z + sgn * 0.03, sgn > 0 ? 0 : Math.PI, winMat2()); s.box(PA, 3.8, 0.3, 0.3, x, 8.7, z + sgn * 0.15);
        for (const d of [-0.8, 0, 0.8]) s.box(PA, 0.14, 6.5, 0.18, x + d, 9.0, z + sgn * 0.08);
        win(s, 2.2, 3.4, x, 2.0, z + sgn * 0.03, sgn > 0 ? 0 : Math.PI, winMat2()); }
    }
    // the porch: the block, its roof, the west front
    const PX0 = -63.5, PX1 = X0, PZ0 = 133.2, PZ1 = 151.8, PH = 24;
    s.box(PS, PX1 - PX0, PH - 2, PZ1 - PZ0, (PX0 + PX1) / 2, 0, (PZ0 + PZ1) / 2);
    roofX(PX0 + 4, PX1, (PZ0 + PZ1) / 2, PZ1 - PZ0 - 2, PH - 2.3, 6.3);
    for (const z of [PZ0, PZ1]) for (let x = PX0 + 9; x < PX1 - 2; x += 7.5) { s.box(PA, 1.2, PH, 1.2, x, 0, z + (z > 140 ? 0.6 : -0.6)); pinnacle(s, x, PH, z + (z > 140 ? 0.6 : -0.6), 0.45, 5.0, PA); win(s, 2.6, 7.0, x + 3.7, 10.0, z + (z > 140 ? 0.03 : -0.03), z > 140 ? 0 : Math.PI, winMat2()); }
    for (const [tz, sz] of [[135.6, -1], [148.4, 1]]) {   // the two towers of the west front
      s.box(PS, 5.4, PH, 5.4, PX0 + 2.2, 0, tz); for (const y of [7, 13, 18.5]) s.box(PA, 5.7, 0.35, 5.7, PX0 + 2.2, y, tz);
      for (const y of [8, 14]) win(s, 1.2, 3.6, PX0 - 0.53, y, tz, -Math.PI / 2, winMat2());
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; for (let k = -1; k <= 1; k++) s.box(PA, 0.8, 1.0, 0.5, PX0 + 2.2 + Math.sin(a) * 2.5 + Math.cos(a) * k * 1.8, PH, tz + Math.cos(a) * 2.5 - Math.sin(a) * k * 1.8, a); }
      pyramidRoof(s, PR, PX0 + 2.2, PH, tz, 4.6, 4.6, 10);
      s.box(M.gold, 0.12, 1.6, 0.12, PX0 + 2.2, PH + 10, tz);
      for (const dz of [-2.3, 2.3]) pinnacle(s, PX0 - 0.3, PH, tz + dz, 0.35, 3.5, PA);
    }
    { const gs = new THREE.Shape(); gs.moveTo(-4.4, 0); gs.lineTo(4.4, 0); gs.lineTo(0, 6.0); gs.closePath(); const gg = new THREE.ExtrudeGeometry(gs, { depth: 1.0, bevelEnabled: false }); gg.rotateY(-Math.PI / 2); gg.translate(PX0 + 0.5, PH - 2, 142.0); s.add(PS, gg); }
    s.box(PA, 1.4, 6, 1.4, PX0 + 0.2, PH + 1.5, 142.0); pyramidRoof(s, PR, PX0 + 0.2, PH + 7.5, 142.0, 1.6, 1.6, 3.0);
    s.box(statueM, 0.7, 2.0, 0.5, PX0 - 0.6, PH + 2.0, 142.0);
    s.box(PS, 1.2, PH - 2, 7.4, PX0 + 0.2, 0, 142.0);                       // the face between the towers, forward of the block
    win(s, 6.6, 9.5, PX0 - 0.42, 11.0, 142.0, -Math.PI / 2, winMat2());     // the great west window
    for (const d of [-2.2, -1.1, 0, 1.1, 2.2]) s.box(PA, 0.4, 8.8, 0.2, PX0 - 0.45, 11.0, 142.0 + d);
    s.box(PA, 0.4, 0.25, 6.4, PX0 - 0.45, 15.8, 142.0);
    { const d = lancet(4.6, 8.6); d.rotateY(-Math.PI / 2); d.translate(PX0 - 0.43, 0, 142.0); s.add(M.dark, d); const m = lancet(5.8, 9.6); m.rotateY(-Math.PI / 2); m.translate(PX0 - 0.41, 0, 142.0); s.add(PA, m); }
    s.box(PA, 1.2, 0.5, 7.4, PX0 - 0.2, 10.0, 142.0);
    s.done(WEST);
  }
  // ---- the river terrace: the paved deck between the front and the river wall, the granite parapet with piers at the
  // lamp standards, benches along the wall
  {
    const t = new Build(), TX0 = 54.4, TX1 = 66.0, Z0 = 42.4, Z1 = 248.2;
    const pave = boxMat({ map: tex('ashlar'), tile: [2.4, 2.4], color: mix(P.text, P.o1, 0.4), rough: 0.9, bump: 0.01 });
    t.box(pave, TX1 - TX0, 0.08, Z1 - Z0, (TX0 + TX1) / 2, 0, (Z0 + Z1) / 2);
    t.box(PA, 0.7, 1.05, Z1 - Z0, TX1 + 0.05, 0, (Z0 + Z1) / 2); t.box(PA, 0.95, 0.18, Z1 - Z0, TX1 + 0.05, 1.05, (Z0 + Z1) / 2);
    for (let z = Z0 + 1.2; z < Z1; z += 14) { t.box(PA, 1.25, 1.45, 1.25, TX1 + 0.05, 0, z); }
    const bench = boxMat({ color: mix(P.peach, P.o0, 0.55), rough: 0.8, bump: 0, pat: 'wood' });
    for (let z = Z0 + 8; z < Z1 - 4; z += 14) { t.box(bench, 0.6, 0.45, 2.4, TX1 - 1.0, 0, z); t.box(bench, 0.12, 0.5, 2.4, TX1 - 0.7, 0.45, z); }
    t.done(WEST);
  }
  b.done(WEST);
}

// ---------------------------------------------------------------------------------------------- Victoria Tower
// the palace's south-west tower: 98.5 m to the base of the flagstaff (Barry, 1843–1860), the body 22.1 m square with
// octagonal turrets at the corners (25.9 m over all, OSM). The Sovereign's Entrance, a 15 m arch, on the south and west
// faces; two stages of three tall two-light windows under crocketed ogee hoods, niche bands, an open arcade, the pierced
// parapet at 77 m; the turrets break into openwork lanterns and spirelets to 96 m; the dark iron roof rises 4.9 m with a
// gilt railing, four arched iron ribs carry a gilt crown, and the flagstaff (Union Flag daily since 2010) reaches 120 m
{
  const V = META.victoriaTower, g = new THREE.Group(); g.position.set(V.x, 0, V.z); WEST.add(g);
  const stoneCol = mix(P.text, P.rose, 0.45).lerp(P.yellow, 0.1);
  const VS = boxMat({ map: tex('pal_stone'), tile: [7.4, 8.0], color: stoneCol, bump: 0.05 });
  const VA = boxMat({ map: tex('ashlar'), tile: [3.2, 3.2], color: stoneCol, bump: 0.03 });
  const VR = boxMat({ map: tex('pal_roof'), tile: [3.0, 3.0], color: mix(P.s0, P.green, 0.2).lerp(P.crust, 0.3), rough: 0.5, metal: 0.45 });
  live.flood.push([VS, 0.4], [VA, 0.4]);
  const b = new Build(), B = 22.1, h2 = B / 2, H = 77, TR = 10.5;
  PLACES.victoria = new THREE.Vector3(V.x, 60, V.z);
  b.box(VS, B, H, B, 0, 0, 0);
  for (let f = 0; f < 4; f++) {
    const ry = f * Math.PI / 2;
    const P4 = (mat, geo, x, y, z) => { geo.translate(x, y, z); b.add(mat, geo, 0, 0, 0, ry); };
    const bx = (mat, w, h, d, x, y, z) => { const geo = new THREE.BoxGeometry(w, h, d); geo.translate(0, h / 2, 0); P4(mat, geo, x, y, z); };
    // string courses at the stage breaks, the intermediate shafts either side of the windows
    for (const y of [22, 35.5, 39, 45.5, 59, 63, 68.5, 73.5]) bx(VA, B - 1, 0.4, 0.5, 0, y, h2);
    for (const x of [-4.4, 4.4]) bx(VA, 0.5, H - 22, 0.45, x, 22, h2 + 0.1);
    // the two window stages: three tall two-light windows under ogee hoods with crockets
    for (const [y0, hh] of [[23.5, 11.0], [47, 11.2]]) for (const dx of [-2.9, 0, 2.9]) {
      const wg = lancet(2.0, hh); wg.translate(dx, y0, h2 + 0.03); b.add(winMat2(), wg, 0, 0, 0, ry);
      bx(VA, 0.12, hh - 0.8, 0.14, dx, y0, h2 + 0.08);
      for (const y of [y0 + hh * 0.33, y0 + hh * 0.66]) bx(VA, 2.0, 0.12, 0.14, dx, y, h2 + 0.08);
      const og = new THREE.ConeGeometry(1.35, 2.4, 4); og.rotateY(Math.PI / 4); og.scale(1, 1, 0.25); og.translate(dx, y0 + hh + 1.0, h2 + 0.2); b.add(VA, og, 0, 0, 0, ry);
      const fi = new THREE.ConeGeometry(0.16, 0.8, 4); fi.translate(dx, y0 + hh + 2.5, h2 + 0.25); b.add(VA, fi, 0, 0, 0, ry);
    }
    // niche bands: small arcaded niches with statues; the open arcade under the parapet
    for (const [y0, hh] of [[39.6, 5.4], [63.4, 4.8]]) for (let k = -6; k <= 6; k++) {
      const ng = lancet(0.9, hh - 0.6); ng.translate(k * 1.35, y0, h2 + 0.02); b.add(M.dark, ng, 0, 0, 0, ry);
      bx(VA, 0.18, hh - 0.6, 0.3, k * 1.35 + 0.67, y0, h2 + 0.12);
      if (k % 2 === 0) { const st = new THREE.CylinderGeometry(0.16, 0.22, 1.7, 6); st.translate(k * 1.35, y0 + 0.9, h2 + 0.15); b.add(VA, st, 0, 0, 0, ry); }
    }
    for (let k = -4; k <= 4; k++) { const ag = lancet(1.3, 3.8); ag.translate(k * 2.0, 69.2, h2 + 0.02); b.add(M.dark, ag, 0, 0, 0, ry); }
    // the pierced parapet and its pinnacles; a gilt-tipped pinnacle at mid-face
    const pg = new THREE.PlaneGeometry(B - 4, 2.0); const uv = pg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 6); pg.translate(0, H + 1.0, h2 - 0.2); b.add(vParM, pg, 0, 0, 0, ry);
    bx(VA, B - 4, 0.3, 0.6, 0, H + 2.0, h2 - 0.2);
    for (const x of [-5.5, 0, 5.5]) { const pn = new THREE.ConeGeometry(0.32, x ? 3.0 : 4.6, 4); pn.translate(x, H + 2.3 + (x ? 1.5 : 2.3), h2 - 0.2); b.add(VA, pn, 0, 0, 0, ry); if (!x) { const ball = new THREE.SphereGeometry(0.22, 6, 4); ball.translate(0, H + 7.0, h2 - 0.2); b.add(M.gold, ball, 0, 0, 0, ry); } }
    // the statues round the arch and the royal arms over it
    if (f === 0 || f === 3) {
      const shG = new THREE.BoxGeometry(3.2, 2.6, 0.25); shG.translate(0, 18.6, h2 + 0.14); b.add(M.gold, shG, 0, 0, 0, ry);
      for (const x of [-6.2, 6.2]) for (const y of [4, 10]) { const st = new THREE.CylinderGeometry(0.28, 0.36, 2.6, 6); st.translate(x, y, h2 + 0.45); b.add(VA, st, 0, 0, 0, ry); const cn = new THREE.ConeGeometry(0.55, 1.6, 6); cn.translate(x, y + 3.6, h2 + 0.45); b.add(VA, cn, 0, 0, 0, ry); }
    }
  }
  // the Sovereign's Entrance: a deep moulded arch 15 m high on the south (+z) and west (-x) faces
  const arch = new THREE.Shape(); arch.moveTo(-4.2, 0); arch.lineTo(-4.2, 9.8); arch.quadraticCurveTo(-4.2, 13.8, 0, 15); arch.quadraticCurveTo(4.2, 13.8, 4.2, 9.8); arch.lineTo(4.2, 0); arch.closePath();
  const archG = new THREE.ShapeGeometry(arch, 10);
  const mould = new THREE.Shape(); mould.moveTo(-5.6, 0); mould.lineTo(-5.6, 10); mould.quadraticCurveTo(-5.6, 15.4, 0, 16.8); mould.quadraticCurveTo(5.6, 15.4, 5.6, 10); mould.lineTo(5.6, 0); mould.lineTo(4.2, 0); mould.lineTo(4.2, 9.8); mould.quadraticCurveTo(4.2, 13.8, 0, 15); mould.quadraticCurveTo(-4.2, 13.8, -4.2, 9.8); mould.lineTo(-4.2, 0); mould.closePath();
  const mouldG = new THREE.ExtrudeGeometry(mould, { depth: 0.9, bevelEnabled: false, curveSegments: 10 });
  for (const ry of [0, -Math.PI / 2]) {
    const a = archG.clone(); a.translate(0, 0, h2 + 0.04); a.rotateY(ry); b.add(M.dark, a);
    const m = mouldG.clone(); m.translate(0, 0, h2 - 0.2); m.rotateY(ry); b.add(VA, m);
    const gate = new THREE.PlaneGeometry(7.6, 5.4); gate.translate(0, 2.7, h2 + 0.08); gate.rotateY(ry); b.add(M.gold, gate);
  }
  // octagonal corner turrets: shafts to the parapet, two-storey openwork lanterns, crocketed spirelets with gilt finials
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = sx * TR, z = sz * TR, r = 2.45;
    b.cyl(VS, r, r, H, x, 0, z, 8, Math.PI / 8);
    for (const y of [22, 39, 59, 73.5]) b.cyl(VA, r + 0.2, r + 0.2, 0.45, x, y, z, 8, Math.PI / 8);
    for (const [y0, hh] of [[H, 5.6], [H + 6.1, 4.8]]) {
      b.cyl(VA, r * 0.92, r * 0.92, 0.5, x, y0, z, 8, Math.PI / 8);
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + Math.PI / 8, px = Math.cos(a) * r * 0.85, pz = Math.sin(a) * r * 0.85; b.box(VA, 0.3, hh, 0.3, x + px, y0 + 0.5, z + pz); }
      b.cyl(M.dark, r * 0.55, r * 0.55, hh, x, y0 + 0.5, z, 8);
      b.cyl(VA, r * 0.95, r * 0.92, 0.6, x, y0 + hh, z, 8, Math.PI / 8);
    }
    const sp = new THREE.ConeGeometry(r * 0.9, 7.0, 8); sp.rotateY(Math.PI / 8); sp.translate(0, H + 11.6 + 3.5, 0); b.add(VA, sp, x, 0, z);
    for (let k = 1; k <= 4; k++) for (let s = 0; s < 8; s++) { const a = s * Math.PI / 4, t = k / 5, rr = r * 0.9 * (1 - t) + 0.1; const cr = new THREE.ConeGeometry(0.13, 0.4, 4); cr.rotateZ(-0.9); cr.rotateY(-a); b.add(VA, cr, x + Math.cos(a) * rr, H + 11.6 + 7.0 * t, z + Math.sin(a) * rr); }
    b.add(M.gold, new THREE.SphereGeometry(0.4, 8, 6), x, H + 18.9, z);
    b.cyl(M.gold, 0.06, 0.06, 1.2, x, H + 19.2, z, 4);
  }
  // the iron roof, its gilt railing, the crown of four arched ribs, and the flagstaff
  pyramidRoof(b, VR, 0, H + 0.2, 0, B - 3.4, B - 3.4, 4.9);
  for (let f = 0; f < 4; f++) {
    const ry = f * Math.PI / 2, L = B - 3.4;
    for (let k = 0; k <= 16; k++) { const pg = new THREE.BoxGeometry(0.06, 1.8, 0.06); pg.translate(-L / 2 + L * k / 16, H + 1.1, L / 2); b.add(M.gold, pg, 0, 0, 0, ry); }
    const rail = new THREE.BoxGeometry(L, 0.1, 0.1); rail.translate(0, H + 2.0, L / 2); b.add(M.gold, rail, 0, 0, 0, ry);
  }
  {
    const top = H + 14.0, c = new THREE.Vector3(0, top, 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const a = new THREE.Vector3(sx * 7.4, H + 2.0, sz * 7.4), m = new THREE.Vector3(sx * 4.2, H + 11.2, sz * 4.2);
      const crv = new THREE.QuadraticBezierCurve3(a, m, c);
      b.add(M.gold, new THREE.TubeGeometry(crv, 14, 0.22, 6, false));
      for (let k = 1; k < 7; k++) { const p = crv.getPoint(k / 7); b.add(M.gold, new THREE.ConeGeometry(0.12, 0.5, 4), p.x, p.y + 0.3, p.z); }
    }
    b.add(M.gold, new THREE.TorusGeometry(1.4, 0.14, 6, 16).rotateX(Math.PI / 2), 0, H + 9.8, 0);
    b.add(M.gold, new THREE.SphereGeometry(0.7, 10, 8), 0, top + 0.3, 0);
  }
  b.cyl(M.iron, 0.5, 0.2, 43, 0, H + 0.5, 0, 8);
  b.add(M.gold, new THREE.SphereGeometry(0.55, 8, 6), 0, H + 43.6, 0);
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
  flag.position.set(0.3, H + 39.6, 0); flag.castShadow = true; g.add(flag);
  live.flag = { mesh: flag, base: Float32Array.from(fg.attributes.position.array) };
}

// ---------------------------------------------------------------------------------------------- the Central Tower
// the octagon over the Central Lobby (Barry's ventilation tower, 91 m; 60 ft across, Thornbury): over the map's drum a
// lantern of tall two-light windows on every face (25–49 m), pinnacled shafts standing free at its corners, a stone
// pyramid with lucarnes, an open upper lantern, and the crocketed spire with a gilt crown finial
{
  const C = META.centralTower, b = new Build(), A = 8.6, y0 = 25;
  const stoneCol = mix(P.text, P.rose, 0.45).lerp(P.yellow, 0.1);
  const CS = boxMat({ map: tex('pal_stone'), tile: [5.0, 6.0], color: stoneCol, bump: 0.05 });
  const CA = boxMat({ map: tex('ashlar'), tile: [3.0, 3.0], color: stoneCol, bump: 0.03 });
  live.flood.push([CS, 0.38], [CA, 0.38]);
  const R = A / Math.cos(Math.PI / 8), side = 2 * A * Math.tan(Math.PI / 8);
  PLACES.central = new THREE.Vector3(C.x, 60, C.z);
  b.cyl(CS, R, R, 24, C.x, y0, C.z, 8, Math.PI / 8);
  for (const y of [y0, y0 + 11.5, y0 + 23.2]) b.cyl(CA, R + 0.3, R + 0.3, 0.5, C.x, y, C.z, 8, Math.PI / 8);
  for (let f = 0; f < 8; f++) {
    const a = f * Math.PI / 4;
    for (const dx of [-side * 0.22, side * 0.22]) {
      const wg = lancet(1.25, 19.0); wg.translate(dx, y0 + 2.6, A + 0.04); wg.rotateY(a); b.add(winMat2(), wg, C.x, 0, C.z);
      for (const yy of [6.8, 11.0, 15.2]) { const tr = new THREE.BoxGeometry(1.3, 0.12, 0.12); tr.translate(dx, y0 + 2.6 + yy, A + 0.08); tr.rotateY(a); b.add(CA, tr, C.x, 0, C.z); }
      const mu = new THREE.BoxGeometry(0.1, 18, 0.12); mu.translate(dx, y0 + 2.6 + 9, A + 0.08); mu.rotateY(a); b.add(CA, mu, C.x, 0, C.z);
    }
    // a gable over each face, crocketed, with a finial
    const gb = new THREE.ConeGeometry(side * 0.62, 3.6, 4); gb.rotateY(Math.PI / 4); gb.scale(1, 1, 0.18); gb.translate(0, y0 + 24 + 1.8, A - 0.1); gb.rotateY(a); b.add(CA, gb, C.x, 0, C.z);
    // the free-standing corner shafts with their pinnacles, tied to the lantern by small flying arches
    const ca = a + Math.PI / 8, sx = C.x + Math.sin(ca) * (R + 1.6), sz = C.z + Math.cos(ca) * (R + 1.6);
    b.cyl(CA, 0.55, 0.62, 24.5, sx, y0, sz, 6);
    pinnacle(b, sx, y0 + 24.5, sz, 0.55, 6.2, CA);
    strut(b, CA, V3(sx, y0 + 20.5, sz), V3(C.x + Math.sin(ca) * R, y0 + 22.5, C.z + Math.cos(ca) * R), 0.18);
  }
  // the stone pyramid with four lucarnes, the upper lantern and its pinnacles
  const py = new THREE.CylinderGeometry(3.9, R * 0.98, 6.0, 8); py.rotateY(Math.PI / 8); py.translate(0, y0 + 24.5 + 3.0, 0); b.add(CS, py, C.x, 0, C.z);
  for (let f = 0; f < 4; f++) { const a = f * Math.PI / 2 + Math.PI / 4; const lg = new THREE.BoxGeometry(1.6, 2.2, 1.2); lg.translate(0, y0 + 26.4, A * 0.62); lg.rotateY(a); b.add(CA, lg, C.x, 0, C.z); const lc = new THREE.ConeGeometry(1.1, 1.6, 4); lc.rotateY(Math.PI / 4); lc.translate(0, y0 + 29.3, A * 0.62); lc.rotateY(a); b.add(CA, lc, C.x, 0, C.z); }
  const UL = 3.6, ul0 = y0 + 29.5;
  b.cyl(CA, UL / Math.cos(Math.PI / 8), UL / Math.cos(Math.PI / 8), 9.0, C.x, ul0, C.z, 8, Math.PI / 8);
  for (let f = 0; f < 8; f++) {
    const a = f * Math.PI / 4;
    for (const dx of [-0.42, 0.42]) { const wg = lancet(0.62, 6.6); wg.translate(dx, ul0 + 1.2, UL + 0.03); wg.rotateY(a); b.add(M.dark, wg, C.x, 0, C.z); }
    const ca = a + Math.PI / 8, px = C.x + Math.sin(ca) * (UL / Math.cos(Math.PI / 8) + 0.5), pz = C.z + Math.cos(ca) * (UL / Math.cos(Math.PI / 8) + 0.5);
    pinnacle(b, px, ul0, pz, 0.32, 11.5, CA);
  }
  // the spire: crockets up its eight ribs, the gilt crown finial at 91 m
  const s0 = ul0 + 9.0, sh = 88.6 - s0;
  const sp = new THREE.CylinderGeometry(0.2, UL * 0.95, sh, 8); sp.rotateY(Math.PI / 8); sp.translate(0, s0 + sh / 2, 0); b.add(CS, sp, C.x, 0, C.z);
  for (let f = 0; f < 8; f++) for (let k = 1; k < 12; k++) {
    const t = k / 12, rr = (UL * 0.95 * (1 - t) + 0.2 * t) / Math.cos(Math.PI / 8) + 0.05, a = f * Math.PI / 4 + Math.PI / 8;
    const cr = new THREE.ConeGeometry(0.16, 0.5, 4); cr.rotateZ(-0.8); cr.rotateY(-a + Math.PI / 2); b.add(CA, cr, C.x + Math.sin(a) * rr, s0 + sh * t, C.z + Math.cos(a) * rr);
  }
  b.add(M.gold, new THREE.TorusGeometry(0.42, 0.1, 6, 12).rotateX(Math.PI / 2), C.x, 88.9, C.z);
  b.add(M.gold, new THREE.SphereGeometry(0.4, 8, 6), C.x, 89.5, C.z);
  b.cyl(M.gold, 0.06, 0.06, 1.4, C.x, 89.8, C.z, 4); b.box(M.gold, 0.7, 0.1, 0.1, C.x, 90.6, C.z);
  b.done(WEST);
}

// ---------------------------------------------------------------------------------------------- Tower Bridge
// Horace Jones and John Wolfe Barry, 1886–1894. Built from the published figures and photos (research_tb): two river piers
// of 56.4 × 21.3 m with round cutwaters, 61 m apart; on each a steel-framed tower of 14.5 × 21.5 m clad in rock-faced
// Cornish granite with Portland stone dressings, string courses at 5.5 / 13.5 / 21.5 / 30.5 / 41 m above the road, round
// corner turrets turning octagonal under stone spirelets, a steep slate pyramid with dormers and a gilded crown (ridge
// 58 m, crown 63 m above the road). The high-level walkways (floor 43.5 m above high water, 3.05 m wide, 18.4 m apart)
// with their cream X-lattice, the traceried panels and gilded bosses. The side spans (82.3 m) hang from stiff lattice
// chains: a long link from the main tower down to a pin just above the road, a short one up to the abutment tower.
// Light blue chains, royal blue deck girders, cast-iron quatrefoil parapets and lamp standards. At night the 2012 scheme:
// the stone floodlit, white LED lines on the chains and under the walkways, the deck's underside blue.
// TB.lift (0…1) raises the bascules.
export const TB = { lift: 0 };
{
  const br = META.bridges.filter((b) => b.k === 'towerbridge').sort((a, b) => b.len - a.len)[0];
  if (br) {
    const g = new THREE.Group(); g.position.set(br.x, 0, br.z); g.rotation.y = br.ang; WEST.add(g);
    const L = br.len, mid = L / 2, HW = META.water + 1.2, R = HW + 7.6, RW = 14.9, b = new Build();
    // materials: the generated textures (tex/tb_*.jpg), tinted to the palette
    const granite = boxMat({ map: tex('tb_granite'), tile: [3.2, 3.2], color: mix(P.text, P.o2, 0.18).lerp(P.yellow, 0.04), bump: 0.05 });
    const portland = boxMat({ map: tex('tb_stone'), tile: [3.0, 3.0], color: mix(P.text, P.yellow, 0.14).lerp(P.text, 0.3), bump: 0.02 });
    const slate = boxMat({ map: tex('tb_slate'), tile: [2.4, 2.4], color: mix(P.s1, P.blue, 0.3).lerp(P.text, 0.25), rough: 0.5, metal: 0.2, bump: 0.03 });
    const sky = boxMat({ map: tex('tb_steel'), tile: [2.6, 2.6], color: mix(P.sky, P.text, 0.62), rough: 0.5, metal: 0.15, bump: 0.02 });
    const royal = boxMat({ map: tex('tb_steel'), tile: [2.6, 2.6], color: mix(P.sapph, P.blue, 0.4).lerp(P.crust, 0.15), rough: 0.45, metal: 0.35, bump: 0.02 });
    const cream = boxMat({ color: mix(P.text, P.yellow, 0.12), rough: 0.55, metal: 0.2, bump: 0, tile: [1, 1], pat: 'paint', col2: mix(P.o1, P.peach, 0.3) });
    const glassD = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.blue, 0.2), roughness: 0.25, metalness: 0.4 });
    const winL = lit(mix(P.yellow, P.peach, 0.35), 0.3), led = lit(mix(P.text, P.sky, 0.25), 2.2), blueLed = lit(mix(P.blue, P.sapph, 0.4), 1.8);
    live.flood.push([granite, 0.3], [portland, 0.42], [slate, 0.12], [cream, 0.15]);
    // canvas: the walkways' traceried panels, the parapets' quatrefoils (one bay each, repeated along the length)
    const canvasTex = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
    const tracery = canvasTex(256, 96, (c, w, h) => {
      c.fillStyle = '#e9e1cf'; c.fillRect(0, 0, w, h); c.strokeStyle = '#6fa6bd'; c.lineWidth = 10; c.strokeRect(0, 0, w, h);
      c.strokeStyle = '#1c1f2b'; c.lineWidth = 4;
      for (const cx of [w * 0.25, w * 0.75]) { c.beginPath(); c.moveTo(cx - 52, h - 18); c.quadraticCurveTo(cx - 52, 22, cx, 16); c.quadraticCurveTo(cx + 52, 22, cx + 52, h - 18); c.stroke();
        for (const dx of [-22, 22]) { c.beginPath(); c.arc(cx + dx, 46, 14, Math.PI, 0); c.stroke(); } c.beginPath(); c.arc(cx, 30, 9, 0, 7); c.stroke(); }
    });
    const quatre = canvasTex(128, 64, (c, w, h) => {
      c.fillStyle = '#26345e'; c.fillRect(0, 0, w, h); c.strokeStyle = '#e8e4da'; c.lineWidth = 5;
      for (const [x, y] of [[w / 2, h / 2 - 11], [w / 2, h / 2 + 11], [w / 2 - 11, h / 2], [w / 2 + 11, h / 2]]) { c.beginPath(); c.arc(x, y, 11, 0, 7); c.stroke(); }
      c.fillStyle = '#e8e4da'; c.fillRect(0, 0, 6, h); c.fillRect(0, 0, w, 6); c.fillRect(0, h - 6, w, 6);
    });
    const tracM = new THREE.MeshStandardMaterial({ map: tracery, roughness: 0.6, metalness: 0.15 }), quatM = new THREE.MeshStandardMaterial({ map: quatre, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide });
    const strip = (bb, mat, len, h, period, x, y, z, ry) => { const p = new THREE.PlaneGeometry(len, h); const uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / period); p.translate(0, h / 2, 0); p.rotateY(ry); p.translate(x, y, z); bb.add(mat, p); };
    const PIER = 21.3, PL = 56.4, TX = 14.5, TZ = 21.5, T = [mid - 30.5 - PIER / 2, mid + 30.5 + PIER / 2], AX = 15, AZ = 22, A = [T[0] - PIER / 2 - 82.3 - AX / 2, T[1] + PIER / 2 + 82.3 + AX / 2];
    const WZ = 9.2, WY = HW + 43.5, WD = 4.4, TOP = R + 63;
    PLACES.towerbridge = new THREE.Vector3(br.x + Math.cos(br.ang) * mid, 30, br.z - Math.sin(br.ang) * mid);
    const px = Math.sin(br.ang), pz = Math.cos(br.ang);   // across the bridge (downstream side)
    TB.view = Math.atan2(-pz, -px); TB.at = [PLACES.towerbridge.x, PLACES.towerbridge.z]; TB.ang = br.ang;
    TB.box = { pts: [[A[0] - AX / 2, -PL / 2], [A[1] + AX / 2, -PL / 2], [A[1] + AX / 2, PL / 2], [A[0] - AX / 2, PL / 2]].map(([u, v]) => [br.x + Math.cos(br.ang) * u + px * v, br.z - Math.sin(br.ang) * u + pz * v]), y0: META.water, y1: TOP };
    const x0 = T[0] + TX / 2, x1 = T[1] - TX / 2;   // the towers' inner faces: the walkways and the bascules between them
    BRIDGE_ROADS.push({ x: br.x, z: br.z, ang: br.ang, len: L, y: R, w: RW, gap: [x0 - 2, x1 + 2], tb: true });

    // a pointed arch as a path (for holes) and its curve (for the ribs)
    const archPts = (w, h, n = 10) => { const r = w / 2, ys = h - w * 0.75, left = [[-r, 0], [-r, ys]];
      for (let k = 1; k <= n; k++) { const t = k / n, u = 1 - t; left.push([u * u * -r + 2 * u * t * -r, u * u * ys + 2 * u * t * (h - w * 0.15) + t * t * h]); }
      return left.concat(left.slice(0, -1).reverse().map(([x, y]) => [-x, y])); };
    // a wall with a pointed opening through it, extruded along x (the road runs through it)
    const archWall = (mat, cx, depth, width, y0, y1, aw, ah) => {
      const s = new THREE.Shape(); s.moveTo(-width / 2, 0); s.lineTo(width / 2, 0); s.lineTo(width / 2, y1 - y0); s.lineTo(-width / 2, y1 - y0); s.closePath();
      const hole = new THREE.Path(); archPts(aw, ah).forEach(([u, v], i) => (i ? hole.lineTo(u, v + (R - y0)) : hole.moveTo(u, v + (R - y0)))); s.holes.push(hole);
      const e = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 6 }); e.rotateY(Math.PI / 2); e.translate(cx - depth / 2, y0, 0); b.add(mat, e);
      // riveted steel ribs lining the arch
      const pts = archPts(aw - 0.5, ah - 0.25);
      for (let x = cx - depth / 2 + 0.8; x < cx + depth / 2 - 0.5; x += 1.6) for (let i = 1; i < pts.length; i++) strut(b, sky, V3(x, R + pts[i - 1][1], pts[i - 1][0]), V3(x, R + pts[i][1], pts[i][0]), 0.16, 0.16, 4);
    };
    // a pointed two-light window with its Portland surround, or a single light; f: the face (0 +z, PI -z, PI/2 +x, -PI/2 -x)
    const winAt = (x, y, z, ry, double, h) => {
      const w = double ? 2.5 : 1.1;
      win(b, w + 0.7, h + 0.55, x, y - 0.3, z, ry, portland);
      const n = V3(Math.sin(ry), 0, Math.cos(ry)).multiplyScalar(0.04);
      win(b, w, h, x + n.x, y, z + n.z, ry, (x * 7 + y * 3 + z * 5) % 4 < 1 ? winL : glassD);
      if (double) { const m = new THREE.BoxGeometry(0.22, h - 0.4, 0.12); m.rotateY(ry); m.translate(x + n.x * 2, y + (h - 0.4) / 2, z + n.z * 2); b.add(portland, m); }
    };
    // ---- the river piers
    for (const cx of T) {
      b.box(granite, PIER, R - 1 - (HW - 6), PL - PIER, cx, HW - 6, 0);
      for (const sz of [-1, 1]) b.cyl(granite, PIER / 2, PIER / 2, R - 1 - (HW - 6), cx, HW - 6, sz * (PL - PIER) / 2, 24);
      // the coping: one stadium-shaped slab standing just proud of the pier's top (a box and two discs at one height flickered)
      const cr = PIER / 2 + 0.3, ch = (PL - PIER) / 2, cs = new THREE.Shape(); cs.moveTo(cr, -ch); cs.lineTo(cr, ch); cs.absarc(0, ch, cr, 0, Math.PI, false); cs.lineTo(-cr, -ch); cs.absarc(0, -ch, cr, Math.PI, Math.PI * 2, false);
      const ce = new THREE.ExtrudeGeometry(cs, { depth: 0.62, bevelEnabled: false, curveSegments: 12 }); ce.rotateX(-Math.PI / 2); ce.translate(cx, R - 1.58, 0); b.add(portland, ce);
      b.box(granite, PIER - 0.6, 1.15, PL - PIER - 2, cx, R - 1.0, 0);   // the deck of the pier round the tower (footways), its top just under the bascules' footways
    }
    // ---- the main towers
    for (const cx of T) {
      archWall(granite, cx, TX, TZ, R - 1, R + 13.5, 15, 12.5);
      b.box(granite, TX, 44 - 13.5, TZ, cx, R + 13.5, 0);
      for (const y of [5.5, 13.5, 21.5, 30.5, 41]) b.box(portland, TX + 0.5, 0.6, TZ + 0.5, cx, R + y - 0.3, 0);   // the string courses (centred on their line, clear of the turrets' steps)
      b.box(portland, TX + 0.7, 1.0, TZ + 0.7, cx, R + 44, 0);                                                   // the cornice
      for (let k = -3; k <= 3; k++) for (const sz of [-1, 1]) b.box(portland, 0.9, 1.4, 0.5, cx + k * 1.9, R + 45, sz * (TZ / 2 + 0.1));   // the openwork parapet
      for (let k = -5; k <= 5; k++) for (const sx of [-1, 1]) b.box(portland, 0.5, 1.4, 0.9, cx + sx * (TX / 2 + 0.1), R + 45, k * 1.9);
      // windows: the narrow river faces (±z) a two-light window between two single lights per stage; the faces along the road (±x) above the arch
      for (const [y, h] of [[7, 5], [15, 5.2], [23, 5.6], [32, 6.5]]) for (const sz of [-1, 1]) {
        const z = sz * (TZ / 2 + 0.03), ry = sz > 0 ? 0 : Math.PI; winAt(cx, R + y, z, ry, true, h); for (const dx of [-4.3, 4.3]) winAt(cx + dx, R + y, z, ry, false, h - 0.6);
      }
      for (const [y, h] of [[15, 5], [23, 5.4]]) for (const sx of [-1, 1]) { const x = cx + sx * (TX / 2 + 0.03), ry = sx * Math.PI / 2; for (const dz of [-6, 6]) winAt(x, R + y, dz, ry, true, h); winAt(x, R + y, 0, ry, false, h - 0.6); }
      for (const sx of [-1, 1]) winAt(cx + sx * (TX / 2 + 0.03), R + 32, 0, sx * Math.PI / 2, true, 6);
      // the corner turrets: round, octagonal at the top, stone spirelets with gilded finials
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = cx + sx * (TX / 2 - 1.2), z = sz * (TZ / 2 - 1.2);
        b.cyl(granite, 2.3, 2.3, 41.5 - 13.5, x, R + 13.5, z, 20); b.cyl(granite, 2.0, 2.0, 14.5, x, R - 1, z, 20);
        b.cyl(portland, 2.55, 2.55, 0.6, x, R + 41, z, 20);
        b.cyl(portland, 2.05, 2.05, 6.5, x, R + 41.6, z, 8);
        for (let a = 0; a < 8; a++) { const r = (a + 0.5) * Math.PI / 4; const w = lancet(0.8, 3.2); w.rotateY(r); w.translate(x + Math.sin(r) * 2.07, R + 43, z + Math.cos(r) * 2.07); b.add(glassD, w); }
        b.cyl(portland, 2.3, 2.3, 0.5, x, R + 48.1, z, 8);
        const c = new THREE.ConeGeometry(2.1, 8, 8); c.translate(0, 4, 0); b.add(portland, c, x, R + 48.6, z);
        for (let a = 0; a < 8; a += 2) { const r = a * Math.PI / 4 + Math.PI / 8; b.box(portland, 0.35, 1.6, 0.35, x + Math.sin(r) * 2.1, R + 48.6, z + Math.cos(r) * 2.1); }   // crockets at the spirelet's foot
        b.cyl(M.gold, 0.06, 0.06, 1.6, x, R + 56.5, z, 4); b.add(M.gold, new THREE.SphereGeometry(0.28, 8, 6), x, R + 56.8, z); b.box(M.gold, 0.9, 0.1, 0.1, x, R + 57.6, z);
      }
      // the slate pyramid with a gabled stone dormer on each face, and the gilded crown
      pyramidRoof(b, slate, cx, R + 45, 0, TX - 3, TZ - 3, 13);
      for (const [dx, dz, ry] of [[0, TZ / 2 - 3.2, 0], [0, -TZ / 2 + 3.2, Math.PI], [TX / 2 - 3.0, 0, Math.PI / 2], [-TX / 2 + 3.0, 0, -Math.PI / 2]]) {
        const dg = new THREE.Group(), db = new Build();
        db.box(portland, 2.8, 3.2, 2.2, 0, 0, 0); const gs = new THREE.Shape(); gs.moveTo(-1.6, 0); gs.lineTo(1.6, 0); gs.lineTo(0, 2.2); gs.closePath();
        const ge = new THREE.ExtrudeGeometry(gs, { depth: 2.6, bevelEnabled: false }); ge.translate(0, 3.2, -1.3); db.add(portland, ge);
        const w = lancet(1.2, 2.3); w.translate(0, 0.5, 1.12); db.add(glassD, w); db.cyl(M.gold, 0.05, 0.05, 1.2, 0, 5.4, 0.9, 4);
        db.done(dg); dg.position.set(cx + dx, R + 45.5, dz); dg.rotation.y = ry; g.add(dg);
      }
      b.cyl(M.gold, 0.5, 0.7, 1.2, cx, R + 58, 0, 12); b.add(M.gold, new THREE.SphereGeometry(0.6, 10, 8), cx, R + 59.8, 0);
      for (let a = 0; a < 4; a++) { const r = a * Math.PI / 2; b.box(M.gold, 0.18, 1.6, 0.9, cx + Math.sin(r) * 0.45, R + 59.3, Math.cos(r) * 0.45, r); }   // the crown's arches
      b.cyl(M.gold, 0.06, 0.06, 2.6, cx, R + 60.4, 0, 4); b.box(M.gold, 1.1, 0.14, 0.14, cx, R + 62.2, 0);
    }
    // ---- the abutment towers on the shores: granite, crenellated corner bastions, hipped slate roof, the arms on the gables
    for (const cx of A) {
      archWall(granite, cx, AX, AZ, R - 6, R + 10.5, 15, 9.5);
      b.box(granite, AX, 12 - 10.5, AZ, cx, R + 10.5, 0); b.box(portland, AX + 0.6, 0.6, AZ + 0.6, cx, R + 12, 0);
      const hr = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4); hr.rotateY(Math.PI / 4); hr.scale(AX - 2, 6, AZ - 2); hr.translate(cx, R + 12.6 + 3, 0); b.add(slate, hr);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x = cx + sx * (AX / 2 - 1.4), z = sz * (AZ / 2 - 1.4);
        b.box(granite, 3.5, R + 14 - (R - 6), 3.5, x, R - 6, z); b.box(portland, 3.9, 0.5, 3.9, x, R + 14, z);   // a little proud of the tower's cap
        for (const [mx, mz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3], [0, -1.3], [0, 1.3], [-1.3, 0], [1.3, 0]]) b.box(portland, 0.7, 0.9, 0.7, x + mx, R + 14.5, z + mz); }
      for (const sx of [-1, 1]) { const gs = new THREE.Shape(); gs.moveTo(-4, 0); gs.lineTo(4, 0); gs.lineTo(0, 4.5); gs.closePath(); const ge = new THREE.ExtrudeGeometry(gs, { depth: 0.8, bevelEnabled: false });
        ge.rotateY(Math.PI / 2); ge.translate(cx + sx * (AX / 2 - 0.4) - 0.4, R + 12.6, 0); b.add(portland, ge);
        b.box(M.gold, 0.2, 1.8, 1.4, cx + sx * (AX / 2 + 0.45), R + 13.2, 0); b.box(M.gold, 0.2, 0.5, 1.8, cx + sx * (AX / 2 + 0.45), R + 15.0, 0);   // the arms and their crest
        for (const dz of [-5.5, 5.5]) winAt(cx + sx * (AX / 2 + 0.03), R + 3.5, dz, sx * Math.PI / 2, false, 3.2); }
    }
    // ---- the side spans: royal blue girders, footways, quatrefoil parapets, lamp standards; the lattice chains above
    const lampM = new THREE.MeshStandardMaterial({ color: P.text, emissive: mix(P.yellow, P.peach, 0.3), emissiveIntensity: 0, roughness: 0.3 }); live.lampMats.push(lampM);
    const lamp = (x, z) => { b.cyl(sky, 0.28, 0.2, 0.9, x, R, z, 8); for (let k = 0; k < 6; k++) { const y = R + 0.9 + k * 0.62; const tw = new THREE.CylinderGeometry(0.1, 0.12, 0.62, 6); tw.rotateY(k * 0.5); tw.translate(x, y + 0.31, z); b.add(sky, tw); }
      b.box(sky, 1.6, 0.12, 0.12, x, R + 4.6, z); for (const d of [-0.8, 0.8]) { b.box(M.dark, 0.42, 0.6, 0.42, x + d, R + 4.05, z); b.box(lampM, 0.32, 0.42, 0.32, x + d, R + 4.12, z); b.add(M.gold, new THREE.SphereGeometry(0.1, 6, 4), x + d, R + 4.75, z); } };
    const spans = [[A[0] + AX / 2, T[0] - PIER / 2], [T[1] + PIER / 2, A[1] - AX / 2]];
    for (const [xa, xb] of spans) {
      const len = xb - xa, xm = (xa + xb) / 2;
      b.box(royal, len, 1.6, RW + 3.4, xm, R - 1.6, 0); b.box(M.dark, len, 0.06, 10.8, xm, R, 0);   // 10.8 m of road between two footways of 3.7 m
      for (const sz of [-1, 1]) { b.box(granite, len, 0.2, 3.7, xm, R, sz * 7.25); b.box(royal, len, 0.3, 0.25, xm, R - 0.2, sz * 9.1); strip(b, quatM, len, 1.1, 1.0, xm, R + 0.2, sz * 9.15, sz > 0 ? 0 : Math.PI);
        b.box(royal, len, 0.12, 0.2, xm, R + 1.3, sz * 9.15); b.box(blueLed, len, 0.15, 0.15, xm, R - 1.75, sz * 9.0); }
      for (let x = xa + 6; x < xb - 3; x += 15) for (const sz of [-1, 1]) lamp(x, sz * 8.85);
    }
    // the chains: two per side span, 18.4 m apart; a long link from the main tower (32 m up) down to a pin 1.8 m above the
    // road about 55 m out, a short one up to the abutment tower (10 m up). Each link is deepest at its tower end.
    for (const side of [0, 1]) {
      const dir = side ? 1 : -1, xT = T[side] + dir * TX / 2, xP = xT + dir * 55, xA = A[side] - dir * AX / 2;
      const links = [[xT, R + 32, 5.5, xP, R + 1.8, 0.4, -3.5], [xP, R + 1.8, 0.4, xA, R + 10, 3.0, -0.8]];
      for (const sz of [-1, 1]) { const z = sz * WZ;
        for (const [xa, ya, da, xb, yb, db, sag] of links) {
          const N = Math.max(8, Math.round(Math.abs(xb - xa) / 2.75)), bot = [], top = [];
          for (let i = 0; i <= N; i++) { const t = i / N, x = xa + (xb - xa) * t, y = ya + (yb - ya) * t + sag * 4 * t * (1 - t), d = da + (db - da) * t; bot.push(V3(x, y, z)); top.push(V3(x, y + d, z)); }
          for (let i = 0; i < N; i++) {
            strut(b, sky, bot[i], bot[i + 1], 0.38, 0.38, 6); strut(b, sky, top[i], top[i + 1], 0.32, 0.32, 6); strut(b, led, top[i].clone().add(V3(0, 0.36, 0)), top[i + 1].clone().add(V3(0, 0.36, 0)), 0.11, 0.11, 4);
            strut(b, cream, bot[i], top[i + 1], 0.13, 0.13, 4); strut(b, cream, top[i], bot[i + 1], 0.13, 0.13, 4);
            if (i) strut(b, sky, bot[i], top[i], 0.14, 0.14, 4);
            if (i % 2 === 0 && bot[i].y > R + 2.6) strut(b, cream, bot[i], V3(bot[i].x, R + 0.2, z), 0.08, 0.08, 4);   // the hangers down to the deck girder
          }
        }
        b.box(sky, 1.6, 1.6, 1.6, xP, R + 1.0, z); b.add(M.gold, new THREE.SphereGeometry(0.35, 8, 6), xP, R + 1.8, z + sz * 0.85);   // the pin
      }
    }
    // the approaches on land rise to the abutment towers
    for (const [xa, xb] of [[A[0] - AX / 2 - 40, A[0] - AX / 2], [A[1] + AX / 2, A[1] + AX / 2 + 40]]) {
      const len = xb - xa, rise = xa < A[0] ? R : -R, gr = new THREE.BoxGeometry(Math.hypot(len, rise), 1.2, RW + 7.4);
      gr.translate(0, -0.6, 0); gr.rotateZ(Math.atan2(rise, len)); gr.translate((xa + xb) / 2, R / 2, 0); b.add(granite, gr);
    }
    // ---- the high-level walkways: light blue chords and posts, the cream X-lattice, traceried panels, gilded bosses, glass
    for (const sz of [-1, 1]) {
      const zc = sz * WZ, xm = (x0 + x1) / 2, len = x1 - x0;
      b.box(sky, len, 0.75, 3.4, xm, WY - 0.75, zc); b.box(sky, len, 0.6, 3.4, xm, WY + WD - 0.6, zc);
      b.box(glassD, len, 0.08, 2.9, xm, WY + 0.02, zc); b.box(led, len, 0.12, 0.12, xm, WY - 0.88, zc + 1.6); b.box(led, len, 0.12, 0.12, xm, WY - 0.88, zc - 1.6);
      for (const fz of [-1, 1]) {
        const z = zc + fz * 1.62;
        strip(b, tracM, len, 1.2, 3.0, xm, WY, z + fz * 0.02, fz > 0 ? 0 : Math.PI);
        for (let x = x0; x < x1 - 0.1; x += 3.0) {
          const xe = Math.min(x1, x + 3.0); strut(b, cream, V3(x, WY + 1.2, z), V3(xe, WY + WD - 0.6, z), 0.13, 0.13, 4); strut(b, cream, V3(x, WY + WD - 0.6, z), V3(xe, WY + 1.2, z), 0.13, 0.13, 4);
        }
        for (let x = x0; x <= x1 + 0.01; x += 6.0) b.box(sky, 0.4, WD - 1.35, 0.36, x, WY + 0.75, z);   // a little thicker than the rail they cross
        b.box(sky, len, 0.25, 0.3, xm, WY + 1.1, z);
      }
      const gl = new THREE.BoxGeometry(len, WD - 2.4, 2.9); gl.translate(xm, WY + 0.8 + (WD - 2.4) / 2, zc); b.add(M.window, gl);
      for (let x = x0 + 3; x < x1 - 1; x += 6) b.add(M.gold, new THREE.SphereGeometry(0.22, 8, 6), x, WY - 0.95, zc + sz * 1.7);   // gilded bosses under the girder
      b.box(M.gold, 0.25, 1.8, 1.4, xm, WY + 1.4, zc + sz * 1.9); b.box(M.gold, 0.25, 0.6, 1.7, xm, WY + 3.3, zc + sz * 1.9);   // the City's arms with the crown at mid-span
    }
    b.done(g, true);
    // ---- the bascules: 30.5 m leaves on four girders, hinged at the piers; they rise up to 86°
    const leafLen = (x1 - x0) / 2, leaves = [];
    for (const side of [0, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(side ? x1 : x0, R, 0); pivot.rotation.y = side ? Math.PI : 0; g.add(pivot);
      const hinge = new THREE.Group(); pivot.add(hinge); leaves.push(hinge);
      const lb = new Build(), Ll = leafLen - 0.15, xm = Ll / 2;
      lb.box(royal, Ll, 0.6, RW, xm, -0.6, 0); lb.box(M.dark, Ll, 0.06, RW - 7.4, xm, 0, 0);
      for (const z of [-5.4, -1.8, 1.8, 5.4]) { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(Ll, 0); s.lineTo(Ll, 0.9); s.lineTo(0, 2.6); s.closePath();
        const e = new THREE.ExtrudeGeometry(s, { depth: 0.6, bevelEnabled: false }); e.rotateX(Math.PI); e.translate(0, -0.6, z - 0.3); lb.add(royal, e); }
      for (const sz of [-1, 1]) { lb.box(granite, Ll, 0.2, 3.7, xm, 0, sz * (RW / 2 - 1.85)); const p = new THREE.PlaneGeometry(Ll, 1.1); const uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * Ll);
        p.translate(xm, 0.75, sz * (RW / 2 + 0.02)); if (sz < 0) p.rotateY(0); lb.add(quatM, p); lb.box(royal, Ll, 0.12, 0.2, xm, 1.3, sz * (RW / 2)); lb.box(blueLed, Ll, 0.15, 0.15, xm, -2.6, sz * (RW / 2 - 0.5)); }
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
    const glass = towerGlass(mix(P.blue, P.s1, 0.55).lerp(P.text, 0.12), { lit: 0.55, detail: tex('lead_glass'), dSize: [12, 16.6] });   // generated curtain wall behind the bracing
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

// St Paul's Cathedral: Christopher Wren, 1675–1710, built in real metres from research_stp (Bell's Cathedrals, Old and
// New London, stpauls.co.uk, OSM way 369161987 and its parts, photos stp00–stp11). The group's origin is the centre of the
// dome over the crossing, local +x runs east along the axis (13° off the map's x), +z south. A Latin cross of Portland
// stone: the two-storey walls with coupled Corinthian pilasters below and Composite above, round-arched windows below
// and pedimented aedicules above (the upper storey a screen wall in front of the flying buttresses), cornices and the
// balustrade of 1718; the west front with its two-storey portico of paired columns (12 below, 8 above), the pediment with
// St Paul on the apex and the two baroque towers to their gilt pineapples at 67.5 m, the clock in the south-west one; the
// semicircular transept porticoes; the dome: stylobate, the peristyle of 32 columns with 8 filled bays, the Stone Gallery
// at 53 m, the attic, the ribbed lead dome to 85 m, the Golden Gallery, the lantern, and the gilt ball and cross at 111 m.
// At night warm floodlight on the stone; the windows only faintly lit.
{
  const L = LM["St Paul's Cathedral"];
  if (L) {
    const g = new THREE.Group(); g.position.set(1630.1, 0, -1657.6); g.rotation.y = 13 * Math.PI / 180; WEST.add(g);
    const b = new Build();
    const ST = boxMat({ map: tex('stp_portland'), tile: [4.2, 4.2], color: mix(P.text, P.yellow, 0.14).lerp(P.o2, 0.12), rough: 0.8, bump: 0.025 });
    const SD = boxMat({ map: tex('stp_portland'), tile: [4.2, 4.2], color: mix(P.text, P.yellow, 0.1).lerp(P.o1, 0.4), rough: 0.85, bump: 0.025 });   // shaded recesses
    const LD = boxMat({ map: tex('stp_lead'), tile: [3.2, 3.2], color: mix(P.text, P.o1, 0.42).lerp(P.peach, 0.06), rough: 0.55, metal: 0.3, bump: 0.02 });
    const glow = lit(mix(P.yellow, P.peach, 0.4), 0.22), dark = M.dark, gold = M.gold;
    live.flood.push([ST, 0.42], [SD, 0.3], [LD, 0.3]);
    const C = (mat, r0, r1, h, x, y, z, seg = 10) => b.cyl(mat, r0, r1, h, x, y, z, seg);
    const statue = (x, y, z, s = 1) => { C(ST, 0.32 * s, 0.42 * s, 1.7 * s, x, y, z, 6); const hd = new THREE.SphereGeometry(0.22 * s, 6, 5); b.add(ST, hd, x, y + 1.9 * s, z); };
    const arch = (w, h) => { const s = new THREE.Shape(), r = w / 2; s.moveTo(-r, 0); s.lineTo(-r, h - r); s.absarc(0, h - r, r, Math.PI, 0, true); s.lineTo(r, 0); s.closePath(); return new THREE.ShapeGeometry(s, 8); };
    const H1 = 17.5, H2 = 31.3;
    // ---- one elevation from A to B (outward normal (-dz, dx) of A→B)
    const face = (A, B, opt = {}) => {
      const dx = B[0] - A[0], dz = B[1] - A[1], Lf = Math.hypot(dx, dz), ry = Math.atan2(-dz / Lf, dx / Lf);
      const put = (mat, geo) => b.add(mat, geo, A[0], 0, A[1], ry);
      const bx = (mat, x0, x1, y0, y1, z0, z1) => { const q = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); q.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); put(mat, q); };
      bx(SD, 0, Lf, 0, 1.8, 0, 0.45);                                         // the rusticated plinth
      bx(ST, 0, Lf, 14.8, 16.9, 0, 0.5); bx(ST, -0.4, Lf + 0.4, 16.9, H1, -0.1, 1.15);   // lower entablature and cornice
      bx(ST, 0, Lf, H1, 18.8, 0, 0.3);                                        // the upper pedestal course
      bx(ST, 0, Lf, 28.9, 30.8, 0, 0.45); bx(ST, -0.4, Lf + 0.4, 30.8, H2, -0.1, 1.05);  // upper entablature and cornice
      if (!opt.noBal) { bx(ST, 0, Lf, H2, H2 + 0.3, 0, 0.6); bx(ST, 0, Lf, H2 + 1.35, H2 + 1.6, 0, 0.6);   // the balustrade of 1718
        for (let x = 0.4; x < Lf - 0.2; x += 0.55) { const c = new THREE.CylinderGeometry(0.12, 0.16, 1.05, 5); c.translate(x, H2 + 0.82, 0.3); put(ST, c); } }
      const n = Math.max(1, Math.round(Lf / (opt.bay || 8.6))), bw = Lf / n;
      for (let i = 0; i <= n; i++) { const x = i * bw;                         // coupled pilasters at every bay line
        for (const d of [-0.75, 0.75]) { const xx = Math.min(Lf - 0.5, Math.max(0.5, x + d)); bx(ST, xx - 0.5, xx + 0.5, 1.8, 14.8, 0, 0.38); bx(ST, xx - 0.55, xx + 0.55, 13.9, 14.8, 0, 0.5); bx(ST, xx - 0.45, xx + 0.45, 18.8, 28.9, 0, 0.32); bx(ST, xx - 0.52, xx + 0.52, 28.0, 28.9, 0, 0.44); } }
      for (let i = 0; i < n; i++) { const x = (i + 0.5) * bw; if (opt.skip && opt.skip(x)) continue;
        const a = arch(2.6, 6.2); a.translate(x, 5.0, 0.06); put(glow, a);    // the round-arched window
        bx(ST, x - 1.6, x + 1.6, 4.6, 5.0, 0, 0.3); bx(ST, x - 0.35, x + 0.35, 10.6, 11.6, 0, 0.3);   // sill, keystone
        bx(ST, x - 1.9, x + 1.9, 11.9, 13.6, 0, 0.18);                         // the garland panel
        bx(SD, x - 1.25, x + 1.25, 20.0, 25.4, 0, 0.08);                        // the upper aedicule (blind in the screen walls)
        for (const d of [-1.5, 1.5]) bx(ST, x + d - 0.22, x + d + 0.22, 19.6, 25.6, 0, 0.3);
        const pd = new THREE.ConeGeometry(2.0, 1.1, 3); pd.rotateY(Math.PI / 6); pd.scale(1, 1, 0.22); pd.translate(x, 26.25, 0.3); put(ST, pd);
        bx(ST, x - 1.9, x + 1.9, 25.6, 25.75, 0, 0.45); }
    };
    // ---- the volumes (real plan: west end u −85.6, nave and choir 37 m wide, transepts to ±35, apse to u 70)
    const vol = (u0, u1, v0, v1, h = H2) => b.box(ST, u1 - u0, h, v1 - v0, (u0 + u1) / 2, 0, (v0 + v1) / 2);
    vol(-85.6, -60, -27.3, 27.3); vol(-60, -18.6, -18.5, 18.5); vol(-18.6, 18.6, -35, 35); vol(18.6, 57, -18.5, 18.5);
    { const ap = new THREE.CylinderGeometry(13, 13, H2, 20, 1, false, 0, Math.PI); ap.translate(0, H2 / 2, 0); b.add(ST, ap, 57, 0, 0); }
    // the elevations, south side west to east, then mirrored to the north
    const S = [[[-85.6, 27.3], [-60, 27.3]], [[-60, 27.3], [-60, 18.5], { bay: 9 }], [[-60, 18.5], [-18.6, 18.5]], [[-18.6, 18.5], [-18.6, 35]],
      [[-18.6, 35], [18.6, 35], { skip: (x) => Math.abs(x - 18.6) < 8 }], [[18.6, 35], [18.6, 18.5]], [[18.6, 18.5], [57, 18.5]]];
    for (const [A, B, o] of S) { face(A, B, o); face([B[0], -B[1]], [A[0], -A[1]], o); }
    face([-85.6, -27.3], [-85.6, 27.3], { skip: (x) => Math.abs(x - 27.3) < 13 });   // the west front behind the portico
    // the apse: pilasters, windows and cornices round the half-cylinder
    for (let k = 0; k <= 8; k++) { const a = -Math.PI / 2 + k * Math.PI / 8, x = 57 + Math.cos(a) * 13.2, z = -Math.sin(a) * 13.2;
      for (const [y0, y1] of [[1.8, 14.8], [18.8, 28.9]]) b.box(ST, 0.9, y1 - y0, 0.9, x, y0, z, a);
      if (k < 8) { const a2 = a + Math.PI / 16, w = arch(2.4, 6.0); w.rotateY(Math.PI / 2 + a2); w.translate(57 + Math.cos(a2) * 13.05, 5, -Math.sin(a2) * 13.05); b.add(glow, w); } }
    for (const [y, h, r] of [[0, 1.8, 13.45], [14.8, 2.7, 13.5], [28.9, 2.4, 13.45]]) { const c = new THREE.CylinderGeometry(r, r, h, 20, 1, false, 0, Math.PI); c.translate(0, y + h / 2, 0); b.add(ST, c, 57, 0, 0); }
    // ---- lead roofs: nave and choir along the axis, the transepts across, a half cone over the apse
    ridgeX(b, LD, -69, 57, 31, H2, 5.0); ridgeZ(b, LD, -35, 35, 31, H2, 5.0, 0);
    { const c = new THREE.ConeGeometry(13, 5, 20, 1, false, 0, Math.PI); c.translate(0, H2 + 2.5, 0); b.add(LD, c, 57, 0, 0); }
    // the transept fronts: pediments (the phoenix with RESURGAM to the south, the royal arms to the north), statues
    for (const sz of [-1, 1]) {
      const pg = new THREE.BufferGeometry(), zf = sz * 35.2, zb = sz * 33.0, hw = 9.2, pt = H2 + 0.3, ph = 5;
      pg.setAttribute('position', new THREE.Float32BufferAttribute([-hw, pt, zf, hw, pt, zf, 0, pt + ph, zf, -hw, pt, zb, 0, pt + ph, zb, hw, pt, zb, -hw, pt, zf, 0, pt + ph, zf, 0, pt + ph, zb, -hw, pt, zf, 0, pt + ph, zb, -hw, pt, zb, hw, pt, zf, hw, pt, zb, 0, pt + ph, zb, hw, pt, zf, 0, pt + ph, zb, 0, pt + ph, zf], 3));
      if (sz < 0) { const p = pg.attributes.position.array; for (let i = 0; i < p.length; i += 9) { for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; } } }
      pg.computeVertexNormals(); b.add(ST, pg);
      statue(0, pt + ph, sz * 34.6, 1.1); for (const d of [-9, 9]) statue(d, H2 + 1.6, sz * 34.9, 1.1);
      for (const u of [-14, -8, 8, 14]) statue(u, H2 + 1.6, sz * 18.9, 1.05);      // the Apostles on the side balustrades
      // the semicircular portico: steps, six columns, the curved entablature and the half-dome
      const th0 = sz > 0 ? -Math.PI / 2 : Math.PI / 2;
      for (let s = 0; s < 4; s++) { const st = new THREE.CylinderGeometry(8.6 - s * 0.45, 8.6 - s * 0.45, 0.38, 24, 1, false, th0, Math.PI); st.translate(0, s * 0.38 + 0.19, 0); b.add(SD, st, 0, 0, sz * 35); }
      for (let k = 0; k < 6; k++) { const a = (k + 0.5) / 6 * Math.PI, x = Math.cos(a) * 6.6, z = sz * (35 + Math.sin(a) * 6.6);
        C(ST, 0.61, 0.61, 11.6, x, 1.5, z, 12); C(ST, 0.82, 0.66, 0.8, x, 13.1, z, 8); }
      for (const [y, h, r] of [[13.9, 1.4, 7.3], [15.3, 0.6, 7.6]]) { const e = new THREE.CylinderGeometry(r, r, h, 24, 1, false, th0, Math.PI); e.translate(0, y + h / 2, 0); b.add(ST, e, 0, 0, sz * 35); }
      const hd = new THREE.SphereGeometry(7.0, 20, 8, th0, Math.PI, 0, Math.PI / 2); hd.scale(1, 0.55, 1); b.add(LD, hd, 0, 15.9, sz * 35);
      for (const u of [-14, 14]) statue(u, H2 + 1.6, sz * 35.3, 1.0);
    }
    // ---- the west front: steps, the two-storey portico, the pediment and its statues
    for (let s = 0; s < 8; s++) { const d = 4.4 + (7 - s) * 0.75; b.box(SD, d, 0.42, 36 - s * 0.3, -85.6 - d / 2, s * 0.42, 0); }
    const PY = 3.36, lowV = [-15.6, -9.0, -2.9, 2.9, 9.0, 15.6], upV = [-9.4, -3.0, 3.0, 9.4];
    b.box(SD, 4.6, 28, 34, -87.9, PY, 0);   // the shaded loggia behind the columns
    b.box(dark, 0.2, 9, 4.2, -90.25, PY, 0); // the great west door
    for (const v of lowV) for (const d of [-0.85, 0.85]) { C(ST, 0.61, 0.61, 10.2, -91.2, PY, v + d, 14); C(ST, 0.85, 0.66, 1.1, -91.2, PY + 10.2, v + d, 8); C(SD, 0.8, 0.8, 0.5, -91.2, PY, v + d, 8); }
    b.box(ST, 5.2, 2.3, 34.6, -89.0, 14.8, 0); b.box(ST, 6.0, 0.7, 35.4, -89.2, 17.1, 0);
    for (const v of upV) for (const d of [-0.8, 0.8]) { C(ST, 0.55, 0.55, 9.2, -90.6, 18.8, v + d, 14); C(ST, 0.78, 0.6, 0.9, -90.6, 28.0, v + d, 8); }
    for (const v of [-11.4, 11.4]) b.box(ST, 1.0, 10.1, 1.0, -90.6, 18.8, v);
    b.box(ST, 4.0, 1.4, 24.2, -89.5, H1, 0); b.box(ST, 4.6, 2.2, 24.2, -89.0, 28.9, 0); b.box(ST, 5.2, 0.6, 24.8, -89.2, 31.1, 0);
    { const sh = new THREE.Shape(); sh.moveTo(-11.3, 0); sh.lineTo(11.3, 0); sh.lineTo(0, 5.5); sh.closePath();
      const pg = new THREE.ExtrudeGeometry(sh, { depth: 4.6, bevelEnabled: false }); pg.rotateY(Math.PI / 2); b.add(ST, pg, -91.3, H2 + 0.6, 0);
      const ty = new THREE.PlaneGeometry(14, 3.2); ty.rotateY(-Math.PI / 2); ty.translate(-91.35, H2 + 1.9, 0); b.add(SD, ty); }   // the Conversion of St Paul
    statue(-89.8, H2 + 6.1, 0, 1.6); for (const v of [-11.6, 11.6]) statue(-89.8, H2 + 0.7, v, 1.45);
    // ---- the two west towers (u −77.3, v ±20.5) above the main cornice
    const pine = new THREE.LatheGeometry([[0, 0], [0.55, 0.1], [0.85, 0.9], [0.9, 1.7], [0.7, 2.5], [0.35, 3.1], [0.1, 3.5], [0, 3.6]].map(([r, y]) => new THREE.Vector2(r, y)), 12);
    const ogee = new THREE.LatheGeometry([[4.1, 0], [4.0, 1.4], [3.4, 2.6], [2.1, 3.6], [1.0, 4.6], [0.75, 5.6], [0.9, 6.2], [0.55, 6.9], [0, 7.0]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
    for (const sz of [-1, 1]) { const u = -77.3, v = sz * 20.5;
      b.box(ST, 13.0, 7.2, 13.0, u, H2, v); b.box(ST, 13.8, 0.6, 13.8, u, H2 + 7.2, v);
      for (const [fx, fz, ry] of [[-6.52, 0, -Math.PI / 2], [6.52, 0, Math.PI / 2], [0, 6.52, 0], [0, -6.52, Math.PI]]) {
        const r = new THREE.TorusGeometry(2.0, 0.28, 6, 20); r.rotateY(ry); r.translate(u + fx, H2 + 3.8, v + fz); b.add(ST, r);
        if (!(sz > 0 && fx < 0)) { const o = new THREE.CircleGeometry(1.9, 20); o.rotateY(ry); o.translate(u + fx * 1.003, H2 + 3.8, v + fz * 1.003); b.add(dark, o); } }
      for (const [cx, cz] of [[-6, -6], [-6, 6], [6, -6], [6, 6]]) statue(u + cx, H2 + 7.8, v + cz, 1.2);
      C(ST, 4.6, 4.6, 9.5, u, H2 + 7.8, v, 20);
      for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; for (const d of [-0.5, 0.5]) { const aa = a + d * 0.22; C(ST, 0.42, 0.42, 8.4, u + Math.cos(aa) * 5.9, H2 + 7.8, v + Math.sin(aa) * 5.9, 8); }
        b.box(ST, 2.2, 1.2, 2.2, u + Math.cos(a) * 5.9, H2 + 16.2, v + Math.sin(a) * 5.9, -a); }
      for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2, w = arch(1.1, 3.2); w.rotateY(Math.PI / 2 - a); w.translate(u + Math.cos(a) * 4.62, H2 + 10.5, v + Math.sin(a) * 4.62); b.add(dark, w); }
      C(ST, 5.0, 5.0, 1.1, u, H2 + 17.3, v, 20);
      C(ST, 3.9, 3.9, 5.8, u, H2 + 18.4, v, 8);
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; b.box(ST, 0.8, 5.8, 0.8, u + Math.cos(a) * 4.0, H2 + 18.4, v + Math.sin(a) * 4.0, -a); }
      C(ST, 4.4, 4.4, 0.7, u, H2 + 24.2, v, 16);
      b.add(LD, ogee.clone(), u, H2 + 24.9, v);
      b.add(gold, pine.clone(), u, H2 + 31.9, v);   // the gilt pineapple, its tip at 67.5 m
    }
    // the clock on the south-west tower's west face: a black dial with gilt ring and numerals; hands in London time
    { const cv = document.createElement('canvas'); cv.width = cv.height = 256; const x2 = cv.getContext('2d');
      x2.fillStyle = '#16161e'; x2.beginPath(); x2.arc(128, 128, 126, 0, Math.PI * 2); x2.fill(); x2.strokeStyle = '#d8b45a'; x2.lineWidth = 6; x2.stroke();
      x2.fillStyle = '#d8b45a'; x2.font = 'bold 30px Georgia, serif'; x2.textAlign = 'center'; x2.textBaseline = 'middle';
      ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((t, i) => { const a = i * Math.PI / 6; x2.save(); x2.translate(128 + Math.sin(a) * 98, 128 - Math.cos(a) * 98); x2.rotate(a); x2.fillText(t, 0, 0); x2.restore(); });
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
      const dm = new THREE.MeshStandardMaterial({ map: tx, emissiveMap: tx, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 }); dm.userData.k = 0.35; live.windowMats.push(dm);
      const piv = new THREE.Group(); piv.position.set(-77.3 - 6.56, H2 + 3.8, 20.5); piv.rotation.y = -Math.PI / 2; g.add(piv);
      piv.add(new THREE.Mesh(new THREE.CircleGeometry(1.9, 32), dm));
      const hand = (len, w) => { const p = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.05), gold); m.position.set(0, len / 2 - 0.15, 0.06); p.add(m); piv.add(p); return p; };
      (live.stpClock ||= []).push({ m: hand(1.6, 0.12), h: hand(1.05, 0.18) }); }
    // ---- the dome
    C(ST, 20.4, 20.4, 9.7, 0, H2, 0, 40);                                       // the stylobate
    C(ST, 21.0, 21.0, 0.6, 0, H2 + 9.1, 0, 40);
    C(SD, 16.6, 16.6, 25, 0, 41, 0, 40);                                        // the drum core behind the peristyle
    for (let k = 0; k < 32; k++) { const a = (k + 0.5) / 32 * Math.PI * 2, x = Math.cos(a) * 19.6, z = Math.sin(a) * 19.6;
      C(ST, 0.62, 0.62, 9.9, x, 41, z, 10); C(ST, 0.85, 0.66, 1.1, x, 50.9, z, 8);
      if (k % 4 === 0) { const a2 = a + Math.PI / 32; b.box(ST, 2.6, 11, 2.2, Math.cos(a2) * 19.0, 41, Math.sin(a2) * 19.0, -a2);   // the 8 filled bays with niches
        const nw = arch(1.2, 3.6); nw.rotateY(Math.PI / 2 - a2); nw.translate(Math.cos(a2) * 20.12, 44.5, Math.sin(a2) * 20.12); b.add(dark, nw); } }
    C(ST, 20.8, 20.8, 2.0, 0, 52, 0, 40); C(ST, 21.2, 21.2, 0.7, 0, 54, 0, 40);   // entablature, the Stone Gallery floor
    for (let k = 0; k < 220; k++) { const a = k / 220 * Math.PI * 2; C(ST, 0.1, 0.13, 0.9, Math.cos(a) * 20.9, 54.7, Math.sin(a) * 20.9, 4); }
    { const r = new THREE.TorusGeometry(20.9, 0.16, 4, 64); r.rotateX(Math.PI / 2); b.add(ST, r, 0, 55.7, 0); }
    C(ST, 17.1, 17.1, 1.0, 0, 64.4, 0, 40); C(ST, 17.4, 17.4, 0.6, 0, 65.4, 0, 40);   // the attic cornice
    for (let k = 0; k < 32; k++) { const a = k / 32 * Math.PI * 2; b.box(ST, 0.9, 8.2, 0.5, Math.cos(a) * 16.65, 56.2, Math.sin(a) * 16.65, -a);
      if (k % 2) { const w = new THREE.PlaneGeometry(1.4, 3.0); w.rotateY(Math.PI / 2 - a); w.translate(Math.cos(a) * 16.63, 59.8, Math.sin(a) * 16.63); b.add(glow, w); } }
    const dome = new THREE.SphereGeometry(16, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2); dome.scale(1, 19 / 16, 1); b.add(LD, dome, 0, 66, 0);
    for (let k = 0; k < 32; k++) { const a = k / 32 * Math.PI * 2, pts = [];   // the 32 ribs over the attic pilasters
      for (let i = 0; i <= 14; i++) { const t = i / 14 * Math.PI / 2 * 0.93; pts.push(new THREE.Vector3(Math.cos(a) * Math.cos(t) * 16.12, Math.sin(t) * 19.1, Math.sin(a) * Math.cos(t) * 16.12)); }
      b.add(LD, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.18, 4), 0, 66, 0); }
    for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; b.box(LD, 0.9, 1.4, 1.0, Math.cos(a) * 9.6, 66 + 15.3, Math.sin(a) * 9.6, -a); }   // the light wells
    C(ST, 4.6, 4.6, 1.0, 0, 84.6, 0, 20);                                       // the Golden Gallery
    { const r = new THREE.TorusGeometry(4.55, 0.07, 4, 32); r.rotateX(Math.PI / 2); b.add(dark, r, 0, 86.6, 0); for (let k = 0; k < 40; k++) { const a = k / 40 * Math.PI * 2; C(dark, 0.03, 0.03, 1.0, Math.cos(a) * 4.55, 85.6, Math.sin(a) * 4.55, 3); } }
    b.box(ST, 6.9, 8.6, 6.9, 0, 85.6, 0);                                       // the lantern with its four columned porticos
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, cx = Math.cos(a), cz = Math.sin(a);
      for (const d of [-1.6, 1.6]) C(ST, 0.3, 0.3, 4.6, cx * 4.1 - cz * d, 86.6, cz * 4.1 + cx * d, 8);
      b.box(ST, 1.5, 0.8, 4.2, cx * 4.05, 91.2, cz * 4.05, -a); const w = arch(1.3, 3.2); w.rotateY(Math.PI / 2 - a); w.translate(cx * 3.47, 87.4, cz * 3.47); b.add(dark, w); }
    b.box(ST, 7.6, 0.9, 7.6, 0, 92.2, 0); C(ST, 3.0, 3.0, 2.6, 0, 93.1, 0, 16);
    { const cu = new THREE.SphereGeometry(2.6, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2); cu.scale(1, 1.3, 1); b.add(LD, cu, 0, 95.7, 0); }
    C(ST, 0.55, 0.3, 3.0, 0, 99.0, 0, 10); C(gold, 0.42, 0.25, 3.6, 0, 102.0, 0, 10);
    b.add(gold, new THREE.SphereGeometry(0.95, 20, 14), 0, 106.6, 0);          // the gilt ball and the cross, its top at 111 m
    b.box(gold, 0.42, 4.0, 0.42, 0, 107.0, 0); b.box(gold, 0.42, 0.42, 2.7, 0, 109.35, 0);
    b.done(g);
    SIGHTS.stpauls = { at: [1622, -1654], y: 55 };
    PLACES.stpauls = new THREE.Vector3(1630.1, 70, -1657.6);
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
    const glass = towerGlass(mix(P.s1, P.sky, 0.25).lerp(P.text, 0.22), { lit: 0.4, detail: tex('shard_glass'), dSize: [12, 50] }); glass.side = THREE.DoubleSide;   // generated extra-white glass with blinds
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

// 30 St Mary Axe, the Gherkin: Foster + Partners with Arup, 2001–2004 (research_gherkin). 179.8 m, 40 floors over the
// ground floor (5.25 m, then 4.15 m each). The real profile: 49.3 m across at the ground, 56.15 m at level 17, 26.5 m at
// level 39, then the glass dome (30 m wide, 22 m high) with the lens on top. The steel diagrid: 18 A-frames in every
// two-storey band, nodes and hoops at every second floor, each ring turned 10°; exposed and cased white only in the
// ground band, where the glazing steps back behind the arches. The skin of flat panels, a facet per floor and 5°; the
// six light wells turn 5° per floor and draw the six dark spirals (a third of each 60° sector). The bronze cradle ring
// at the dome's foot. At night the office floors are lit cool white (not all), the spirals stay dark, the dome warm.
{
  const L = LM['30 St Mary Axe'];
  if (L) {
    const g = new THREE.Group(); g.position.set(L.x, 0, L.z); WEST.add(g);
    const b = new Build(), H = 179.8, ZD = 157.8, NS = 72;
    const rad0 = (z) => z <= 71.65 ? 28.075 - 3.425 * ((71.65 - z) / 71.65) ** 2 : 28.075 - 13.075 * ((Math.min(z, ZD) - 71.65) / 86.15) ** 2;
    const domeAt = (t) => { const u = 1 - t; return [u * u * 15 + 2 * u * t * 8.4, u * u * ZD + 2 * u * t * H + t * t * H]; };   // the dome's Bézier (r, z)
    const lvl = [0]; for (let z = 5.25; z < ZD - 1; z += 4.15) lvl.push(z); lvl.push(ZD);
    // the glass: three materials (office glass lit, office glass mostly dark, the grey light wells), the dome darker
    const gt = tex('gk_glass'), dt = tex('gk_dark');
    const gMat = (map, col, k, em) => { const m = new THREE.MeshStandardMaterial({ map, color: col, roughness: 0.18, metalness: 0.55, emissive: em, emissiveMap: map, emissiveIntensity: 0, flatShading: true }); m.userData.k = k; live.windowMats.push(m); return m; };
    const cool = mix(P.text, P.sky, 0.35), warm = mix(P.yellow, P.peach, 0.35);
    const glassA = gMat(gt, mix(P.teal, P.sky, 0.35).lerp(P.text, 0.35), 0.55, cool), glassB = gMat(gt, mix(P.teal, P.sky, 0.35).lerp(P.text, 0.3), 0.1, cool);
    const wellM = gMat(dt, mix(P.s2, P.blue, 0.2).lerp(P.text, 0.42), 0.04, cool), domeM = gMat(dt, mix(P.s1, P.teal, 0.25).lerp(P.text, 0.2), 1.1, warm);
    const steel = boxMat({ color: mix(P.text, P.s2, 0.25), rough: 0.4, metal: 0.5, bump: 0 }), bronzeM = M.bronze || M.gold;
    // the facets: one per floor and 5°, in rows; each facet's two triangles carry diagonal UVs (the diamond mullions)
    const geos = new Map([[glassA, []], [glassB, []], [wellM, []], [domeM, []]]);
    // a facet a (s, f) – c (s + 1, f) – d (s + 1, f + 1) – e (s, f + 1), split along c–e: two triangles, each its own material
    const tri = (mat, p, q, r, uv) => geos.get(mat).push([p, q, r, uv]);
    const facet = (mat, a, c, d, e, [s, f], mat2 = mat) => { tri(mat, a, e, c, [[s, f], [s, f + 1], [s + 1, f]]); tri(mat2, c, e, d, [[s + 1, f], [s, f + 1], [s + 1, f + 1]]); };
    const P3 = (r, z, a) => [r * Math.cos(a), z, r * Math.sin(a)];
    const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
    for (let f = 0; f < lvl.length - 1; f++) {
      const z0 = lvl[f], z1 = lvl[f + 1], inset = z1 <= 9.41 ? 1.4 : 0;
      for (let s = 0; s < NS; s++) {
        const a0 = s / NS * Math.PI * 2, a1 = (s + 1) / NS * Math.PI * 2, r0 = rad0(z0) - inset, r1 = rad0(z1) - inset;
        // the light wells: a third of every 60°, rising to the left seen from outside, their edges along the diagonals
        const office = hash(f, Math.floor(s / 9)) < 0.62 ? glassA : glassB, w = (s + f) % 12;
        const m1 = inset === 0 && w >= 1 && w <= 4 ? wellM : office, m2 = inset === 0 && w <= 3 ? wellM : office;
        facet(m1, P3(r0, z0, a0), P3(r0, z0, a1), P3(r1, z1, a1), P3(r1, z1, a0), [s, f], m2);
      }
    }
    const DR = 10;
    for (let k = 0; k < DR; k++) { const [r0, z0] = domeAt(k / DR), [r1, z1] = domeAt((k + 1) / DR);
      for (let s = 0; s < NS; s++) { const a0 = s / NS * Math.PI * 2, a1 = (s + 1) / NS * Math.PI * 2; facet(domeM, P3(r0, z0, a0), P3(r0, z0, a1), P3(r1, z1, a1), P3(r1, z1, a0), [s, k]); } }
    for (const [mat, list] of geos) {
      const pos = [], uv = [];
      for (const [p, q, r, st] of list) {
        pos.push(...p, ...q, ...r);
        for (const [i, j] of st) uv.push((i + j) / 21, (i - j) / 21);   // a pane of the texture's grid per facet, set diagonally
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m);
    }
    // the diagrid: rings of 18 nodes at the ground and every second floor, each turned 10°; the A-frames between them
    const rings = [0]; for (let n = 2; n <= 38; n += 2) rings.push(Math.min(5.25 + (n - 1) * 4.15, ZD));
    rings.forEach((z, k) => {
      const r = rad0(z) + 0.18, rr = (j) => (j * 20 + k * 10) * rad;
      if (k) for (let j = 0; j < 18; j++) strut(b, steel, V3(...P3(r, z, rr(j))), V3(...P3(r, z, rr(j + 1))), 0.14, 0.14, 4);   // the hoop
      if (k === rings.length - 1) return;
      const z2 = rings[k + 1], r2 = rad0(z2) + 0.18, th = k === 0 ? 0.55 : 0.2 + 0.1 * (1 - k / 19);
      for (let j = 0; j < 18; j++) { const p = V3(...P3(k === 0 ? r - 0.18 : r, z, rr(j))), ang2 = (j * 20 + (k + 1) * 10) * rad;
        strut(b, steel, p, V3(...P3(r2, z2, ang2)), th, th, 6); strut(b, steel, p, V3(...P3(r2, z2, ang2 - 20 * rad)), th, th, 6); }
    });
    // the ground band: white-cased arches, the soffit over the recessed glazing, the entrance canopies (west, St Mary Axe; east)
    { const sof = new THREE.RingGeometry(rad0(9.4) - 1.45, rad0(9.4) + 0.1, 72); sof.rotateX(Math.PI / 2); sof.translate(0, 9.38, 0); b.add(steel, sof); }
    for (const a of [Math.PI, 0]) { const c = new THREE.BoxGeometry(3.2, 0.35, 8.5); c.translate(rad0(4) + 0.6, 4.6, 0); c.rotateY(-a); b.add(M.dark, c);
      const d = new THREE.PlaneGeometry(5.6, 4.4); d.rotateY(Math.PI / 2); d.translate(rad0(2) - 1.3, 2.2, 0); d.rotateY(-a); b.add(lit(warm, 0.8), d); }
    // the dome: its ribs and rings, the lens on top, the bronze double ring of the cradle track at its foot
    for (let s = 0; s < 36; s++) { const a = s * 10 * rad; let p = V3(...P3(15.15, ZD, a)); for (let k = 1; k <= DR; k++) { const [r, z] = domeAt(k / DR); const q = V3(...P3(Math.max(1.3, r + 0.12), z, a)); strut(b, steel, p, q, 0.09, 0.09, 4); p = q; } }
    for (let k = 2; k < DR; k += 2) { const [r, z] = domeAt(k / DR); const t = new THREE.TorusGeometry(r + 0.1, 0.08, 4, 72); t.rotateX(Math.PI / 2); t.translate(0, z, 0); b.add(steel, t); }
    b.add(lit(warm, 0.5), new THREE.SphereGeometry(1.4, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1), 0, H - 0.25, 0);   // the lens
    for (const [y, r] of [[ZD - 0.6, 15.25], [ZD + 0.5, 15.0]]) { const t = new THREE.TorusGeometry(r, 0.22, 6, 72); t.rotateX(Math.PI / 2); t.translate(0, y, 0); b.add(bronzeM, t); }
    // the plaza: granite paving round the foot, dark granite benches
    { const pv = new THREE.RingGeometry(rad0(0) - 1.5, rad0(0) + 9, 72); pv.rotateX(-Math.PI / 2); pv.translate(0, 0.04, 0); b.add(boxMat({ color: mix(P.s2, P.text, 0.35), rough: 0.8, bump: 0, tile: [1, 1] }), pv);
      for (let k = 0; k < 8; k++) { const a = (k * 45 + 22) * rad, r = rad0(0) + 5; b.box(M.dark, 5, 0.5, 0.9, Math.cos(a) * r, 0, Math.sin(a) * r, -a + Math.PI / 2); } }
    b.done(g);
    SIGHTS.gherkin = { at: [L.x, L.z], y: 100 };
    PLACES.gherkin = new THREE.Vector3(L.x, 110, L.z);
  }
}

// 20 Fenchurch Street, the Walkie-Talkie: Rafael Viñoly, 2014, 160 m, 38 storeys of 3.85 m. Built on the profile of the
// map's 215 parts: about 45 m square at the foot, it widens upward (the south face leans out about 14 m, the north about
// 8 m, the sides swell to 58.6 m at 110 m and draw back again). North and south faces gently concave in plan (the south
// one the "concave mirror" of 2013), east and west convex, clad in silver vertical louvres that run on over the roof.
// The south face carries the horizontal brise-soleil of 2014 (8 blades per floor). On top the Sky Garden (levels
// 35–37): a glazed vault of E–W steel arches 1.2 m deep, rising from 144.8 m at the south edge to 160 m at the north,
// where a 25 m glass wall looks over the City. The building's axis is turned 9.7° clockwise from north.
{
  const L = LM['20 Fenchurch Street'];
  if (L) {
    const ud = [0.9857, 0.1687], vd = [0.1687, -0.9857];        // u across (to the ESE), v to the NNE, in the map's frame
    const g = new THREE.Group(); g.position.set(L.x + 3.08, 0, L.z - 5.26); g.rotation.y = -9.71 * Math.PI / 180; WEST.add(g);
    const b = new Build(), UC = -2.2;
    const tab = (t, y) => { if (y <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (y <= t[i][0]) { const [y0, a] = t[i - 1], [y1, c] = t[i]; return a + (c - a) * (y - y0) / (y1 - y0); } return t[t.length - 1][1]; };
    const VN = [[0, 18.5], [20, 19.3], [50, 20.8], [70, 22.2], [90, 23.6], [110, 24.4], [120, 25.3], [130, 25.8], [135, 26.4], [145, 27.2]];
    const VS = [[0, -25.5], [20, -25.9], [50, -26.9], [70, -28.7], [90, -31.4], [110, -33.8], [120, -36.7], [130, -38.2], [135, -38.3], [145, -39.8]];
    const HW = [[0, 22.7], [20, 23.95], [50, 25.75], [70, 27.6], [90, 28.95], [110, 29.3], [120, 28.85], [130, 28.3], [135, 27.45], [145, 27.45]];
    const sagNS = (y) => 0.8 + 0.3 * y / 135, sagEW = (y) => 2.6 + 0.4 * y / 135;
    // a point of side k (0 south, 1 east, 2 north, 3 west) at s (0…1) on the ring at height y, in local (x = u, z = -v)
    const at = (k, s, y) => {
      const vn = tab(VN, y), vs = tab(VS, y), hw = tab(HW, y), uw = UC - hw, ue = UC + hw, bow = 4 * s * (1 - s);
      let u, v;
      if (k === 0) { u = uw + s * (ue - uw); v = vs + sagNS(y) * bow; }
      else if (k === 1) { v = vs + s * (vn - vs); u = ue + sagEW(y) * bow; }
      else if (k === 2) { u = ue - s * (ue - uw); v = vn - sagNS(y) * bow; }
      else { v = vn - s * (vn - vs); u = uw - sagEW(y) * bow; }
      return [u, y, -v];
    };
    // a quad turned to face away from the building's axis
    const quadOut = (arr, a, c, d, e) => {
      const n = [(c[1] - a[1]) * (d[2] - a[2]) - (c[2] - a[2]) * (d[1] - a[1]), 0, (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0])];
      const mx = (a[0] + c[0] + d[0] + e[0]) / 4 - UC, mz = (a[2] + c[2] + d[2] + e[2]) / 4 - 5.0;
      const ok = n[0] * mx + n[2] * mz > 0;
      (ok ? [a, c, d, a, d, e] : [a, d, c, a, e, d]).forEach((p) => arr.push(...p));
    };
    const mesh = (arr, mat) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); geo.computeVertexNormals(); b.add(mat, geo); };
    const glassN = towerGlass(mix(P.s1, P.teal, 0.25).lerp(P.text, 0.12), { mull: 1.5, floor: 3.85, lit: 0.55, detail: tex('walkie_glass'), dSize: [13.5, 27] });
    const glassS = towerGlass(mix(P.s1, P.teal, 0.25).lerp(P.text, 0.12), { mull: 1.5, floor: 3.85, lit: 0.55, detail: tex('walkie_glass'), dSize: [13.5, 27], hfin: 8 / 3.85, mullCol: mix(P.text, P.o2, 0.15) });
    const fins = towerGlass(mix(P.s1, P.o2, 0.5).lerp(P.text, 0.2), { mull: 1.2, floor: 3.85, lit: 0.6, fin: 0.5, mullCol: mix(P.text, P.o2, 0.1) });
    // the tower: rings every floor up to the Sky Garden's floor (134.75 m), each side its own mesh
    const TOP = 134.75, K = 14, sides = [[], [], [], []];
    for (let y = 0; y < TOP - 0.01; y += 3.85) {
      const y1 = Math.min(TOP, y + 3.85);
      for (let k = 0; k < 4; k++) for (let i = 0; i < K; i++) quadOut(sides[k], at(k, i / K, y), at(k, (i + 1) / K, y), at(k, (i + 1) / K, y1), at(k, i / K, y1));
    }
    mesh(sides[0], glassS); mesh(sides[2], glassN); mesh(sides[1], fins); mesh(sides[3], fins);
    // the lobby's canopy on the north, and the floor of the Sky Garden
    b.box(M.steel || leadM, 26.6, 0.5, 3.8, -2.1, 6.0, -19.7);
    { const ring = []; for (let k = 0; k < 4; k++) for (let i = 0; i < K; i++) { const p = at(k, i / K, TOP); ring.push(new THREE.Vector2(p[0], -p[2])); }
      const fl = new THREE.ExtrudeGeometry(new THREE.Shape(ring), { depth: 0.6, bevelEnabled: false }); fl.rotateX(-Math.PI / 2); fl.translate(0, TOP - 0.6, 0); fl.scale(1, 1, 1); b.add(leadM, fl); }
    // the Sky Garden: the roof's height over (u, v): rising to the north, a flattened arch across with rounded shoulders
    const CR = [[-40, 144.8], [-38, 144.8], [-30, 148.9], [-24, 153.7], [-16, 155.8], [-8, 157.5], [0, 158.8], [8, 159.6], [16, 160], [28, 160]];
    const eave = (v) => Math.min(146.3, tab(CR, v));
    const roofY = (u, v) => { const hw = 27.45, f = Math.min(1, Math.abs(u - UC) / hw), cr = tab(CR, v), ev = eave(v); return ev + (cr - ev) * Math.cbrt(Math.max(0, 1 - f * f * f)); };
    const vs = tab(VS, TOP), vn = tab(VN, TOP), hw = tab(HW, TOP), NU = 24, NV = 26;
    const skyGlass = new THREE.MeshStandardMaterial({ color: mix(P.teal, P.s1, 0.5).lerp(P.text, 0.15), roughness: 0.15, metalness: 0.5, transparent: true, opacity: 0.55, side: THREE.DoubleSide, emissive: mix(P.yellow, P.green, 0.35), emissiveIntensity: 0, depthWrite: false });
    skyGlass.userData.k = 0.35; live.windowMats.push(skyGlass);
    const steel = boxMat({ color: mix(P.text, P.o2, 0.25), rough: 0.4, metal: 0.6, bump: 0, pat: 'metal' });
    const roof = [], walls = [];
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const u0 = UC - hw + 2 * hw * i / NU, u1 = UC - hw + 2 * hw * (i + 1) / NU, v0 = vs + (vn - vs) * j / NV, v1 = vs + (vn - vs) * (j + 1) / NV;
      const P4 = (u, v) => [u, roofY(u, v), -v]; const a = P4(u0, v0), c = P4(u1, v0), d = P4(u1, v1), e = P4(u0, v1); roof.push(...a, ...c, ...d, ...a, ...d, ...e);
    }
    for (let i = 0; i < NU; i++) for (const v of [vs, vn]) {   // the low south glass and the tall north wall
      const u0 = UC - hw + 2 * hw * i / NU, u1 = UC - hw + 2 * hw * (i + 1) / NU;
      walls.push(u0, TOP, -v, u1, TOP, -v, u1, roofY(u1, v), -v, u0, TOP, -v, u1, roofY(u1, v), -v, u0, roofY(u0, v), -v);
    }
    for (let j = 0; j < NV; j++) for (const u of [UC - hw, UC + hw]) {   // the sides, up to the eaves
      const v0 = vs + (vn - vs) * j / NV, v1 = vs + (vn - vs) * (j + 1) / NV;
      walls.push(u, TOP, -v0, u, TOP, -v1, u, eave(v1), -v1, u, TOP, -v0, u, eave(v1), -v1, u, eave(v0), -v0);
    }
    mesh(roof, skyGlass); mesh(walls, skyGlass);
    // the steel arches every 3.9 m, from the side louvres over the roof; mullions on the north wall
    for (let v = vs + 1.0; v < vn; v += 3.9) {
      const pts = []; for (let i = 0; i <= 20; i++) { const u = UC - hw + 2 * hw * i / 20; pts.push(new THREE.Vector3(u, roofY(u, v) + 0.35, -v)); }
      pts.unshift(new THREE.Vector3(UC - hw, TOP, -v)); pts.push(new THREE.Vector3(UC + hw, TOP, -v));
      b.add(steel, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), 40, 0.45, 5));
    }
    for (let u = UC - hw + 1.9; u < UC + hw; u += 3.8) b.box(steel, 0.25, roofY(u, vn) - TOP, 0.4, u, TOP, -vn - 0.1);
    // inside: the planted terraces stepping up to the north, and the bar
    const green = new THREE.MeshStandardMaterial({ color: mix(P.green, P.crust, 0.45), roughness: 1 });
    for (let k = 0; k < 5; k++) b.box(green, 2 * hw - 10, 0.8 + k * 0.9, 6, UC, TOP, -(vs + 8 + k * 7));
    for (let k = 0; k < 18; k++) { const u = UC - hw + 5 + (k * 7.3) % (2 * hw - 10), v = vs + 8 + (k * 11.7) % 32; const c = new THREE.ConeGeometry(1.3, 3.4, 7); c.translate(0, 1.7, 0); b.add(green, c, u, TOP + 1.2 + (v - vs - 8) / 7 * 0.9, -v); }
    b.done(g);
    SIGHTS.walkie = { at: [L.x, L.z], y: 100 };
    PLACES.walkie = new THREE.Vector3(L.x, 110, L.z);
  }
}

// the White Tower, the keep of the Tower of London: begun for William the Conqueror about 1078 (research_tol). Placed on
// its mapped turrets and outline, in its own frame (x east, z south, from the middle of the four turrets): 30.5 × 35.4 m,
// 27 m to the south battlements. Kentish ragstone rubble between pale Portland pilasters and dressings; flat pilaster
// buttresses (4 bays south and north, 5 west, 3 east and the apse of St John's Chapel); a battered plinth; three rows of
// round-headed windows (in the big arched recesses below, Norman paired lights in the two western bays at the top); a
// crenellated parapet. Three square turrets and the round stair turret to 31.5 m, Henry VIII's bulbous lead cupolas with
// balls and the gilt vanes of 1668. On the south face the green oak stair of 2016 rising west to the door 6.4 m up:
// three flights on X-braced trestles with boarded balustrades. East of the apse the stump of the Wardrobe Tower.
{
  const L = LM['White Tower'];
  if (L) {
    const g = new THREE.Group(); g.position.set(3235.754, 0, -1219.279); g.rotation.y = 0.01499; WEST.add(g);
    const b = new Build(), H = 25, TOP = 31.5;
    const rag = boxMat({ map: tex('tol_rag'), tile: [4.2, 4.2], color: mix(P.text, P.o2, 0.15).lerp(P.yellow, 0.05), bump: 0.04 });
    const port = boxMat({ map: tex('tb_stone'), tile: [3.0, 3.0], color: mix(P.text, P.yellow, 0.1), bump: 0.02 });
    const oak = boxMat({ map: tex('tol_oak'), tile: [2.2, 2.2], color: mix(P.peach, P.text, 0.45).lerp(P.s1, 0.15), rough: 0.9, bump: 0.02 });
    const glass = boxMat({ color: mix(P.s0, P.blue, 0.25), rough: 0.25, metal: 0.4, bump: 0 }), winL = lit(mix(P.yellow, P.peach, 0.35), 0.45), led = lit(mix(P.text, P.yellow, 0.35), 1.2);
    live.flood.push([rag, 0.34], [port, 0.42], [oak, 0.2]);
    const rh = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.closePath(); return s; };
    const ring = (w, h, t) => { const s = rh(w, h), p = new THREE.Path(), wi = w - 2 * t, hi = h - t; p.moveTo(-wi / 2, 0); p.lineTo(-wi / 2, hi - wi / 2); p.absarc(0, hi - wi / 2, wi / 2, Math.PI, 0, true); p.lineTo(wi / 2, 0); p.closePath(); s.holes.push(p); return s; };
    const flat = (shape, mat, x, y, z, ry, off = 0) => { const sg = new THREE.ShapeGeometry(shape, 8); sg.rotateY(ry); sg.translate(x + Math.sin(ry) * off, y, z + Math.cos(ry) * off); b.add(mat, sg); };
    // a round-headed window with its Portland surround (and the light, lit at random at night)
    let wn = 0;
    const rwin = (x, y, z, ry, w, h) => { flat(rh(w + 0.6, h + 0.35), port, x, y - 0.25, z, ry, 0.03); flat(rh(w, h), (wn++ * 7) % 5 === 0 ? winL : glass, x, y, z, ry, 0.06); };
    // ---- the body and its faces
    const X0 = -15.75, X1 = 14.7, Z0 = -17.3, Z1 = 18.1;
    b.box(rag, X1 - X0, H, Z1 - Z0, (X0 + X1) / 2, 0, (Z0 + Z1) / 2);
    b.box(leadM, X1 - X0 - 3, 0.3, Z1 - Z0 - 3, (X0 + X1) / 2, H, (Z0 + Z1) / 2);   // the low lead roof behind the parapet
    // [start x, z, direction x, z, length, bays, outward ry]: the bays lie between the turrets, which clasp the corners
    const faces = [[-11.15, Z1, 1, 0, 22.2, 4, 0], [10.0, Z0, -1, 0, 21.15, 4, Math.PI], [X0, -12.65, 0, 1, 26.3, 5, -Math.PI / 2], [X1, -12.8, 0, 1, 17.7, 3, Math.PI / 2]];
    faces.forEach(([sx, sz, dx, dz, len, n, ry], fi) => {
      const nx = Math.sin(ry), nz = Math.cos(ry), P0 = (t, o = 0) => [sx + dx * t + nx * o, sz + dz * t + nz * o];
      b.box(rag, Math.abs(dx) * len + Math.abs(nx) * 1.0, 2.4, Math.abs(dz) * len + Math.abs(nz) * 1.0, ...((p) => [p[0], 0, p[1]])(P0(len / 2, 0.25)));   // the battered plinth
      const [qx, qz] = P0(len / 2, 0.55); b.box(port, Math.abs(dx) * len + Math.abs(nx) * 0.5, 0.25, Math.abs(dz) * len + Math.abs(nz) * 0.5, qx, 2.4, qz);   // the plinth's coping
      const bw = len / n;
      for (let k = 0; k <= n; k++) {   // the pilaster buttresses, stepping back twice, running up through the parapet
        if (fi === 3 && k === n) continue;
        const t = k * bw, wdt = k === 0 || k === n ? 2.4 : 1.5;
        for (const [y0, y1, o] of [[2.4, 12, 0.4], [12, 18.5, 0.28], [18.5, 27.2, 0.16]]) { const p = P0(t, o / 2); b.box(port, Math.abs(dx) * wdt + Math.abs(nx) * o, y1 - y0, Math.abs(dz) * wdt + Math.abs(nz) * o, p[0], y0, p[1]); }
      }
      for (let k = 0; k < n; k++) {
        const door = fi === 0 && k === 0, t = door ? -9.3 - sx : (k + 0.5) * bw, [x, z] = P0(t, 0.0);   // the door over the stair's top landing
        // the entrance storey: a tall window in a big round-arched recess (the door instead in the south-west bay)
        flat(ring(Math.min(3.8, bw - 2.2), 5.4, 0.35), port, x, 4.9, z, ry, 0.03);
        if (door) { const dx2 = x; flat(rh(2.8, 4.1), port, dx2, 6.2, z, ry, 0.05); flat(rh(2.2, 3.7), M.dark, dx2, 6.4, z, ry, 0.08); flat(rh(2.2, 1.2), winL, dx2, 8.9, z, ry, 0.09); }
        else rwin(x, 6.0, z, ry, 1.3, 2.7);
        rwin(x, 12.6, z, ry, 1.2, 2.5);                                                              // the second floor
        if (fi === 0 && k < 2) for (const d of [-0.55, 0.55]) { const [px, pz] = P0(t + d, 0); flat(rh(0.6, 1.5), (k + d > 0) ? winL : glass, px, 19.0, pz, ry, 0.06); }
        if (fi === 0 && k < 2) { flat(ring(2.6, 2.4, 0.28), port, x, 18.7, z, ry, 0.04); const [px, pz] = P0(t, 0.1); b.box(port, Math.abs(dx) * 0.25 + Math.abs(nx) * 0.2, 1.5, Math.abs(dz) * 0.25 + Math.abs(nz) * 0.2, px, 19.0, pz); }
        else rwin(x, 19.0, z, ry, 0.9, 1.7);                                                         // the top floor
        for (const d of [-bw / 4, bw / 4]) { const [px, pz] = P0(t + d, 0); flat(rh(0.3, 1.2), M.dark, px, 1.0, pz, ry, 0.05); }   // the basement slits
      }
      const [cx, cz] = P0(len / 2, 0.15); b.box(port, Math.abs(dx) * len + Math.abs(nx) * 0.3, 0.3, Math.abs(dz) * len + Math.abs(nz) * 0.3, cx, H - 0.6, cz);   // string course
      // the parapet: a solid wall, merlons with Portland copings
      const [px0, pz0] = P0(len / 2, -0.3); b.box(rag, Math.abs(dx) * len + Math.abs(nx) * 0.7, 1.1, Math.abs(dz) * len + Math.abs(nz) * 0.7, px0, H, pz0);
      for (let t = 1.3; t < len - 0.8; t += 2.65) { const [mx, mz] = P0(t, -0.3); b.box(rag, Math.abs(dx) * 1.7 + Math.abs(nx) * 0.7, 0.9, Math.abs(dz) * 1.7 + Math.abs(nz) * 0.7, mx, H + 1.1, mz);
        b.box(port, Math.abs(dx) * 1.8 + Math.abs(nx) * 0.8, 0.15, Math.abs(dz) * 1.8 + Math.abs(nz) * 0.8, mx, H + 2.0, mz); }
    });
    // ---- the apse of St John's Chapel: a half round on the east face, five bays, the parapet round it
    { const AX = 14.7, AZ = 11.3, AR = 6.4;
      const ap = new THREE.CylinderGeometry(AR, AR, H, 24, 1, false, 0, Math.PI); ap.translate(AX, H / 2, AZ); b.add(rag, ap);
      const pl = new THREE.CylinderGeometry(AR + 0.5, AR + 0.5, 2.4, 24, 1, false, 0, Math.PI); pl.translate(AX, 1.2, AZ); b.add(rag, pl);
      const pr = new THREE.CylinderGeometry(AR - 0.3, AR - 0.3, 1.1, 24, 1, false, 0, Math.PI); pr.translate(AX, H + 0.55, AZ); b.add(rag, pr);
      for (let k = 0; k < 6; k++) { const a = k / 5 * Math.PI; for (const [y0, y1, o] of [[2.4, 12, 0.35], [12, 25, 0.2]]) b.box(port, 1.3, y1 - y0, o + 0.3, AX + Math.sin(a) * (AR - 0.15), y0, AZ + Math.cos(a) * (AR - 0.15), a); }
      for (let k = 0; k < 5; k++) { const a = (k + 0.5) / 5 * Math.PI, x = AX + Math.sin(a) * AR, z = AZ + Math.cos(a) * AR; rwin(x, 6.0, z, a, 1.1, 2.6); rwin(x, 12.6, z, a, 1.1, 2.6); rwin(x, 19.0, z, a, 0.9, 1.7); }
      for (let k = 0; k < 9; k++) { const a = (k + 0.5) / 9 * Math.PI; b.box(rag, 1.6, 0.9, 0.7, AX + Math.sin(a) * (AR - 0.3), H + 1.1, AZ + Math.cos(a) * (AR - 0.3), a); b.box(port, 1.7, 0.15, 0.8, AX + Math.sin(a) * (AR - 0.3), H + 2.0, AZ + Math.cos(a) * (AR - 0.3), a); }
    }
    // ---- the turrets: three square (5.5 m) and the round stair turret, to 31.5 m; the lead cupolas, balls and vanes
    const cup = [[2.35, 0], [2.55, 0.55], [2.45, 1.3], [2.0, 2.15], [1.25, 2.85], [0.55, 3.35], [0.22, 3.6], [0.2, 3.8]];
    const vane = (x, z, top, k) => {
      b.add(leadM, new THREE.SphereGeometry(0.34, 10, 8), x, top + 0.25, z);
      b.cyl(M.iron, 0.05, 0.05, 2.9, x, top + 0.5, z, 5);
      b.box(M.iron, 1.2, 0.06, 0.06, x, top + 1.25, z); b.box(M.iron, 0.06, 0.06, 1.2, x, top + 1.25, z);   // the compass arms (N E S W)
      b.add(M.gold, new THREE.SphereGeometry(0.12, 8, 6), x, top + 1.95, z);
      const ry = k * 0.9; const fl = new THREE.BoxGeometry(0.85, 0.6, 0.05); fl.translate(0.45, 0, 0); fl.rotateY(ry); fl.translate(x, top + 2.55, z); b.add(M.gold, fl);   // the banner with the royal arms
      const ar = new THREE.BoxGeometry(1.7, 0.06, 0.06); ar.rotateY(ry); ar.translate(x, top + 2.2, z); b.add(M.iron, ar);
      const cr = new THREE.CylinderGeometry(0.2, 0.15, 0.3, 8); cr.translate(x, top + 3.4, z); b.add(M.gold, cr);   // the crown on top
    };
    [[-13.9, 16.4, 0], [-13.9, -15.4, 0], [13.8, 15.8, 0], [14.0, -16.8, 1]].forEach(([x, z, round], k) => {
      if (round) { b.cyl(rag, 4.0, 4.0, TOP, x, 0, z, 28); b.cyl(port, 4.3, 4.3, 0.45, x, TOP - 0.45, z, 28); b.cyl(port, 4.15, 4.15, 0.25, x, 24.5, z, 28); }
      else { b.box(rag, 5.5, TOP, 5.5, x, 0, z); b.box(port, 6.1, 0.45, 6.1, x, TOP - 0.45, z);
        for (const [qx, qz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (let y = 0.3; y < TOP - 0.6; y += 0.9) { const lng = Math.round(y / 0.9) % 2 === 0, wx = lng ? 0.9 : 0.5, wz = lng ? 0.5 : 0.9; b.box(port, wx, 0.42, wz, x + qx * (2.79 - wx / 2), y, z + qz * (2.79 - wz / 2)); } }   // long-and-short quoins
      const s = round ? 1.4 : 1.0, R = round ? 4.0 : 2.75;
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; for (const y of [27.4, 29.4]) { if (y === 27.4 && i % 2) continue; flat(rh(0.5, 1.15), M.dark, x + Math.sin(a) * R, y, z + Math.cos(a) * R, a, 0.03); } }
      b.add(leadM, new THREE.LatheGeometry(cup.map(([r, y]) => new THREE.Vector2(Math.max(0.01, r * s), y * (round ? 1.15 : 1))), 24), x, TOP, z);
      vane(x, z, TOP + 3.8 * (round ? 1.15 : 1), k);
    });
    // ---- the green oak stair (2016) on the south face: three flights rising west, two landings, the top landing at the door
    { const Z0s = 19.15, Z1s = 21.15, zc = (Z0s + Z1s) / 2;
      const flights = [[5.9, 2.5, 0, 2.13], [0.4, -3.0, 2.13, 4.26], [-4.8, -8.0, 4.26, 6.4]], lands = [[2.5, 0.4, 2.13, Z0s, Z1s], [-3.0, -4.8, 4.26, Z0s, Z1s], [-8.0, -10.9, 6.4, Z1 + 0.05, Z1s]];
      const post = (x, z, y1) => { b.box(oak, 0.26, y1 + 1.15, 0.26, x, 0, z); b.box(oak, 0.34, 0.12, 0.34, x, y1 + 1.15, z); const f = new THREE.ConeGeometry(0.17, 0.3, 4); f.rotateY(Math.PI / 4); f.translate(x, y1 + 1.42, z); b.add(oak, f); };
      const frames = [];
      for (const [u0, u1, y0, y1] of flights) {
        const n = Math.round((y1 - y0) / 0.178), run = (u1 - u0) / n, rise = (y1 - y0) / n;
        for (let i = 0; i < n; i++) b.box(oak, Math.abs(run) + 0.03, 0.06, Z1s - Z0s - 0.3, u0 + run * (i + 0.5), y0 + rise * (i + 1) - 0.06, zc);   // the treads
        for (const z of [Z0s + 0.1, Z1s - 0.1]) {
          strut(b, oak, V3(u0, y0 - 0.15, z), V3(u1, y1 - 0.15, z), 0.14, 0.14, 4);                      // the stringers
          const k = z < zc ? -1 : 1, a = V3(u0, y0, z + k * 0.02), c = V3(u1, y1, z + k * 0.02);           // the close-boarded balustrade
          const q = quad([a.x, a.y, a.z], [c.x, c.y, c.z], [c.x, c.y + 1.1, c.z], [a.x, a.y + 1.1, a.z]), q2 = quad([a.x, a.y, a.z], [a.x, a.y + 1.1, a.z], [c.x, c.y + 1.1, c.z], [c.x, c.y, c.z]);
          b.add(oak, q); b.add(oak, q2); strut(b, oak, V3(u0, y0 + 1.15, z), V3(u1, y1 + 1.15, z), 0.08, 0.08, 4);
        }
        frames.push([u0, y0], [u1, y1]);
      }
      for (const [u0, u1, y, za, zb] of lands) {
        b.box(oak, Math.abs(u1 - u0), 0.25, zb - za, (u0 + u1) / 2, y - 0.25, (za + zb) / 2);
        for (const z of (za < Z0s ? [zb - 0.1] : [za + 0.1, zb - 0.1])) { b.box(oak, Math.abs(u1 - u0), 1.1, 0.08, (u0 + u1) / 2, y, z); b.box(oak, Math.abs(u1 - u0), 0.1, 0.16, (u0 + u1) / 2, y + 1.1, z); }
        if (za < Z0s) b.box(oak, 0.08, 1.1, zb - za, u1, y, (za + zb) / 2);
        frames.push([u0, y], [u1, y]);
      }
      // the trestles: posts at every frame, X-braces between them on both sides, LED spots in the balustrade
      frames.sort((p, q) => q[0] - p[0]);
      const fr = frames.filter((p, i) => !i || Math.abs(p[0] - frames[i - 1][0]) > 0.5);
      fr.forEach(([u, y], i) => { for (const z of [Z0s + 0.1, Z1s - 0.1]) post(u, z, y); if (u < -7.9) post(u, Z1 + 0.2, y);
        if (i) { const [u2, y2] = fr[i - 1], top = Math.min(y, y2) - 0.3; if (top > 1.0) for (const z of [Z0s + 0.1, Z1s - 0.1]) { strut(b, oak, V3(u2, 0.2, z), V3(u, top, z), 0.08, 0.08, 4); strut(b, oak, V3(u, 0.2, z), V3(u2, top, z), 0.08, 0.08, 4); } }
        for (const z of [Z0s + 0.04, Z1s - 0.04]) b.box(led, 0.1, 0.1, 0.02, u - 0.3, y + 0.2, z); });
    }
    // ---- the Wardrobe Tower: the ruined stump (to about 5 m) on its Roman bastion, east of the apse
    { const out = [[28.96, 16.76], [30.42, 16.71], [31.34, 16.17], [31.85, 15.11], [31.76, 13.68], [33.22, 13.63], [33.33, 15.29], [33.09, 16.31], [32.63, 17.14], [31.79, 17.79], [30.78, 18.12], [28.98, 18.2]];
      const s = new THREE.Shape(); out.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z))); s.closePath();
      const e = new THREE.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: false }); e.rotateX(-Math.PI / 2); b.add(rag, e);
      const rng = makeRng(31);
      for (let i = 0; i < out.length - 1; i++) { const [x0, z0] = out[i], [x1, z1] = out[i + 1], h = 1.2 + 2.6 * rng() * (i > 2 && i < 9 ? 1 : 0.4);
        b.box(rag, Math.hypot(x1 - x0, z1 - z0) + 0.3, h, 0.9, (x0 + x1) / 2, 2.2, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0)); } }
    b.done(g);
    SIGHTS.tower = { at: [L.x, L.z], y: 18 };
    PLACES.tower = new THREE.Vector3(L.x, 20, L.z);
  }
}

// the Tower of London's curtain walls, mural towers and gates (drawn by the converter as ragstone): merlons with
// Portland copings along every wall top it hands over
{
  const b = new Build(), rag = boxMat({ map: tex('tol_rag'), tile: [4.2, 4.2], color: mix(P.text, P.o2, 0.15).lerp(P.yellow, 0.05), bump: 0.04 });
  const cap = boxMat({ map: tex('tb_stone'), tile: [3.0, 3.0], color: mix(P.text, P.yellow, 0.1), bump: 0.02 });
  live.flood.push([rag, 0.3]);
  for (const [y, ...pts] of META.castle || []) for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length], len = Math.hypot(x1 - x0, z1 - z0); if (len < 1.6) continue;
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len, nx = -uz, nz = ux, ry = Math.atan2(-uz, ux), n = Math.max(1, Math.round(len / 2.3));
    for (let k = 0; k < n; k++) { const t = (k + 0.5) * len / n, x = x0 + ux * t + nx * 0.3, z = z0 + uz * t + nz * 0.3;
      b.box(rag, Math.min(1.3, len / n - 0.8), 0.95, 0.6, x, y, z, ry); b.box(cap, Math.min(1.4, len / n - 0.7), 0.14, 0.7, x, y + 0.95, z, ry); }
  }
  b.done(WEST);
}

// Tate Modern and Shakespeare's Globe, built by hand from research_tate_globe (Wikipedia, tate.org.uk, Herzog & de Meuron,
// Brick Bulletin, shakespearesglobe.com, OSM parts, photos tate00–07, glo00–04). Both are laid out in a frame of real
// metres: x east, z south from lat 51.5076, lon −0.0994, turned into the Westminster frame (7°)
const BANK = (() => { const g = new THREE.Group(); g.position.set(1638.51, 0, -969.62); g.rotation.y = 7 * Math.PI / 180; WEST.add(g); return g; })();
// Tate Modern: Giles Gilbert Scott's Bankside Power Station (1947–63), a gallery since 2000. The brick hall of 157 × 73 m
// with its parapet at 30 m, groups of tall slit windows between fluted brick piers, fluted friezes and little brick
// finials on the parapet, the glazed café band at its foot; the chimney of 99 m on the river front, square and tapering
// with a recessed slot up each face and fins at the top; the two-storey glass "light beam" on the roof that glows at
// night; the birches of the river forecourt. Behind it the Switch House (Herzog & de Meuron, 2016): a twisted brick
// pyramid of 64.5 m whose square top is turned against its base, its perforated brick lattice glowing after dark.
{
  if (LM['Tate Modern']) {
    const g = new THREE.Group(); g.position.set(4.5, 0, -35.4); g.rotation.y = -4.52 * Math.PI / 180; BANK.add(g);   // origin: the river front at the chimney
    const b = new Build(), H = 30, X0 = -83.4, X1 = 73.8, D = 73;
    const BR = boxMat({ map: tex('tate_brick'), tile: [3.2, 3.2], color: mix(P.text, P.peach, 0.3).lerp(P.o1, 0.5), rough: 0.95, bump: 0.03 });
    const BR2 = boxMat({ map: tex('tate_brick'), tile: [3.2, 3.2], color: mix(P.red, P.peach, 0.5).lerp(P.o1, 0.35), rough: 0.95, bump: 0.03 });
    const slitM = lit(mix(P.yellow, P.peach, 0.4), 0.5), cafe = lit(mix(P.yellow, P.peach, 0.3), 0.7);
    const beamM = new THREE.MeshStandardMaterial({ color: mix(P.green, P.text, 0.65).lerp(P.o2, 0.2), roughness: 0.3, metalness: 0.1, transparent: true, opacity: 0.92, emissive: mix(P.green, P.text, 0.7), emissiveIntensity: 0 });
    beamM.userData.k = 0.75; live.windowMats.push(beamM);
    live.flood.push([BR, 0.18], [BR2, 0.15]);
    b.box(BR, X1 - X0, H, D, (X0 + X1) / 2, 0, D / 2);
    // the faces: [start, end] along the outline, with the side the face looks to (outward normal)
    const faces = [{ A: [X0, 0], B: [X1, 0], n: [0, -1] }, { A: [X1, 0], B: [X1, D], n: [1, 0] }, { A: [X1, D], B: [X0, D], n: [0, 1] }, { A: [X0, D], B: [X0, 0], n: [-1, 0] }];
    for (const f of faces) {
      const L = Math.hypot(f.B[0] - f.A[0], f.B[1] - f.A[1]), ux = (f.B[0] - f.A[0]) / L, uz = (f.B[1] - f.A[1]) / L, ry = Math.atan2(f.n[0], f.n[1]);
      const at = (t, o) => [f.A[0] + ux * t + f.n[0] * o, f.A[1] + uz * t + f.n[1] * o];
      const bx = (mat, t, w, y, h, o, d) => { const [x, z] = at(t, o + d / 2); b.box(mat, w, h, d, x, y, z, ry); };
      bx(BR2, L / 2, L, 4.0, 1.5, 0, 0.25);                                     // the red brick band over the café
      if (f.n[1] <= 0) bx(cafe, L / 2, L - 4, 0.3, 3.6, 0, 0.1);                // the glazed café and shop base (north, west, east)
      bx(BR, L / 2, L + 0.6, H - 0.6, 0.6, 0, 0.5);                              // the parapet coping
      for (let t = 2; t < L - 1; t += 6.2) bx(BR, t, 0.7, H, 0.9, 0, 0.7);        // the brick finials
      // the fluted friezes at the corners: vertical fins under the parapet
      for (const t0 of [1.5, L - 9.5]) for (let t = t0; t < t0 + 8; t += 0.8) bx(BR, t, 0.32, H - 4.2, 3.6, 0, 0.3);
      // slit window groups of five between fluted piers (north: four groups symmetric about the chimney; ends: one)
      const groups = f.n[1] < 0 ? [-62, -32, 32, 62].map((x) => x - X0) : f.n[1] > 0 ? [] : [L / 2];
      for (const c of groups) {
        for (let k = -2; k <= 2; k++) { const t = c + k * 2.5; bx(slitM, t, 1.2, 8, 15, 0, 0.05); }
        for (let k = -2.5; k <= 2.5; k += 1) { const t = c + k * 2.5; bx(BR, t, 1.3, 7, 17, 0, 0.6); for (const d of [-0.4, 0, 0.4]) bx(BR, t + d, 0.16, 7, 17, 0.6, 0.15); }
        for (let t = c - 7; t < c + 7; t += 0.8) bx(BR, t, 0.32, H - 4.2, 3.6, 0, 0.3);   // the frieze above the group
      }
      if (f.n[1] > 0) for (let t = 6; t < L - 5; t += 6.5) bx(slitM, t, 4.2, 21.5, 2.2, 0, 0.05);   // the high horizontal windows of the south side
    }
    // the light beam: two storeys of translucent glass over the northern half of the roof, the chimney cutting through it
    for (const [x0, x1] of [[X0 + 0.5, -7.0], [7.0, X1 - 0.6]]) { b.box(beamM, x1 - x0, 9, 17.6, (x0 + x1) / 2, H, 3.0 + 8.8); for (const y of [H + 4.3, H + 8.6]) b.box(M.dark, x1 - x0 + 0.1, 0.35, 17.7, (x0 + x1) / 2, y, 11.8); }
    // the chimney: 11.6 m square tapering to 9.6 m at 99 m, a recessed slot up each face, fins at the top, a slight cornice
    { const c = new THREE.CylinderGeometry(9.6 / Math.SQRT2, 11.6 / Math.SQRT2, 99, 4, 1); c.rotateY(Math.PI / 4); c.translate(0, 49.5, 2.2); b.add(BR, c);
      for (const [nx, nz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { const ry = Math.atan2(nx, nz);
        for (const y of [0, 60]) { const h = y ? 37 : 60, r = 5.8 - (y + h / 2) / 99 * 1.0; b.box(M.dark, 1.6, h - 2, 0.3, nx * (r - 0.12), y + 2, 2.2 + nz * (r - 0.12), ry); }
        for (let k = -2; k <= 2; k++) { const r = 4.85; b.box(BR, 0.35, 9, 0.5, nx * r + (nz ? k * 0.9 : 0), 88, 2.2 + nz * r + (nx ? k * 0.9 : 0), ry); } }
      b.box(BR, 10.4, 0.8, 10.4, 0, 98.6, 2.2);
      for (const s of [-1, 1]) b.box(BR, 13, 12, 3.7, s * 12.3, 0, -1.85); }   // the low wings at its foot
    // the birches of the river forecourt in rows each side of the chimney axis
    const bark = new THREE.MeshStandardMaterial({ color: mix(P.text, P.s1, 0.15), roughness: 0.8 }), crownM = new THREE.MeshStandardMaterial({ color: mix(P.green, P.yellow, 0.25).lerp(P.s0, 0.25), roughness: 0.9, flatShading: true });
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) { const x = s * (14 + i * 7.5), z = -12 - j * 7;
      b.cyl(bark, 0.14, 0.2, 7, x, 0, z, 5); const cr = new THREE.IcosahedronGeometry(2.4, 0); cr.scale(1, 1.7, 1); cr.translate(x, 9.5, z); b.add(crownM, cr); }
    b.done(g);
    // the Switch House: the ground outline (a square with clipped corners) rising to the turned top square at 64.5 m
    const sb = new Build(), SH = 64.5, P3 = (x, y, h) => new THREE.Vector3(x, h, -y);
    const base = [[-81.2, -58.6], [-47.9, -79.9], [-47.4, -74.4], [-23.7, -35.7], [-32.0, -35.2], [-74.5, -16.0], [-74.7, -18.9], [-85.1, -58.3]];
    const top = [[-77.8, -58.5], [-47.2, -60.9], [-45.0, -34.4], [-75.5, -31.9]];   // top corners over the clipped corners S, E, N, W... in order
    const lat = boxMat({ map: tex('tate_brick'), tile: [2.4, 2.4], color: mix(P.text, P.peach, 0.4).lerp(P.o1, 0.45), rough: 0.95, bump: 0.04 });
    live.flood.push([lat, 0.12]);
    const pos = [], tri = (a, c, d) => pos.push(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
    // base[2k+1]→base[2k+2] is a clipped corner below top[k+1]; base[2k]→base[2k+1] a long side below top[k]→top[k+1]
    for (let k = 0; k < 4; k++) {
      const a = P3(...base[2 * k], 0), c = P3(...base[2 * k + 1], 0), t0 = P3(...top[k], SH), t1 = P3(...top[(k + 1) % 4], SH);
      const n2 = P3(...base[(2 * k + 2) % 8], 0);
      tri(a, t0, c); tri(c, t0, t1);                     // the long face, folded along its diagonal crease
      tri(c, t1, n2);                                    // the clipped corner
    }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fg.computeVertexNormals();
    // keep the faces outward whatever the ring's winding
    { const cxz = P3(-55, -47, 30), p = fg.attributes.position.array; let flip = 0; const n = fg.attributes.normal.array;
      for (let i = 0; i < p.length; i += 9) { const mx = (p[i] + p[i + 3] + p[i + 6]) / 3, mz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3; flip += Math.sign((mx - cxz.x) * n[i] + (mz - cxz.z) * n[i + 2]); }
      if (flip < 0) { for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; } fg.computeVertexNormals(); } }
    sb.add(lat, fg);
    const tg = new THREE.Shape(top.map(([x, y]) => new THREE.Vector2(x, y))); const tgg = new THREE.ShapeGeometry(tg); tgg.rotateX(-Math.PI / 2); tgg.translate(0, SH, 0); sb.add(M.roof || lat, tgg);
    // glowing bands: the glass ribbon at level 4 (~25 m), slots on the creases, the glazed top floor with its loggia
    const band = lit(mix(P.yellow, P.peach, 0.45), 0.85), mottle = lit(mix(P.peach, P.yellow, 0.3), 0.3);
    band.color = mix(P.s1, P.sky, 0.3); mottle.transparent = true; mottle.opacity = 0.0; mottle.depthWrite = false;   // by day: dark glass bands; the lattice glow only after dark
    const ringAt = (h, off) => { const t = h / SH; const pts = [];
      for (let k = 0; k < 4; k++) { const a = base[2 * k], c = base[2 * k + 1], t0 = top[k], t1 = top[(k + 1) % 4];
        const L2 = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];   // the section of the folded face: its edge, the crease, the next edge
        pts.push(L2(a, t0), L2(c, t0), L2(c, t1)); }
      const cx = -55, cy = -47; return pts.map(([x, y]) => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy); return [x + dx / l * off, y + dy / l * off]; }); };
    const ribbon = (mat, h0, h1, off) => { const r0 = ringAt(h0, off), r1 = ringAt(h1, off), ps = [];
      for (let i = 0; i < r0.length; i++) { const j = (i + 1) % r0.length, a = P3(...r0[i], h0), c = P3(...r0[j], h0), d = P3(...r1[j], h1), e = P3(...r1[i], h1); ps.push(a, c, d, a, d, e); }
      const gg = new THREE.BufferGeometry().setFromPoints(ps); gg.computeVertexNormals(); const m2 = mat.clone(); m2.side = THREE.DoubleSide; m2.userData.k = mat.userData.k; live.windowMats.push(m2); sb.add(m2, gg); };
    ribbon(band, 24.5, 27.5, 0.2); ribbon(band, 58.5, 63.5, 0.2); ribbon(mottle, 32, 56, 0.12); (live.fadeByNight ||= []).push(...live.windowMats.slice(-1));
    for (let k = 0; k < 4; k++) { const a = top[(k + 1) % 4], ry = 0; const p = P3(a[0], a[1], SH); sb.box(lat, 1.4, 1.2, 1.4, p.x, SH, p.z, ry); }
    sb.done(BANK);
    SIGHTS.tate = { at: [1641.6, -975], y: 35 };
    PLACES.tate = new THREE.Vector3(1641.6, 45, -975);
  }
}

// Shakespeare's Globe: the reconstruction of 1997 (Theo Crosby, Sam Wanamaker) near the site of the theatre of 1599. A
// twenty-sided ring of green oak frame and white lime plaster, 32 m across, three storeys of galleries round the open yard,
// the first thatched roof allowed in London since 1666 (Norfolk reed, eaves at 10 m, ridge at 14 m); two stair turrets;
// the stage in the south-west sector under its gabled roof, the heavens on two marbled oak columns, the painted frons
// scenae. Warm light in the galleries and a lantern glow on the frame at night.
{
  if (LM["Shakespeare's Globe"]) {
    const g = new THREE.Group(); g.position.set(158.0, 0, -55.7); BANK.add(g);
    const b = new Build(), n = 20, RO = 16.0, RY = 9.84, EV = 10;
    const wallM = boxMat({ map: tex('glo_frame'), tile: [5.0, 3.6], color: mix(P.text, P.yellow, 0.12), rough: 0.95, bump: 0.02 });
    const oak = boxMat({ color: mix(P.s1, P.peach, 0.25).lerp(P.o1, 0.3), rough: 0.9, bump: 0, tile: [1, 1], pat: 'wood' });
    const oakIn = boxMat({ color: mix(P.peach, P.maroon, 0.4).lerp(P.s0, 0.35), rough: 0.85, bump: 0, tile: [1, 1], pat: 'wood' });
    const thatch = boxMat({ map: tex('glo_thatch'), tile: [3.0, 3.0], color: mix(P.yellow, P.o1, 0.45).lerp(P.green, 0.08), rough: 1, bump: 0.08 });
    const plaster = boxMat({ color: mix(P.text, P.yellow, 0.18), rough: 0.95, bump: 0, pat: 'plaster' });
    const leaded = lit(mix(P.yellow, P.peach, 0.4), 0.55), gallery = lit(mix(P.yellow, P.peach, 0.35), 0.4);
    live.flood.push([wallM, 0.22], [thatch, 0.08], [oak, 0.15]);
    const V = (k, r) => { const a = k / n * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r]; };
    for (let k = 0; k < n; k++) {
      // the outer wall bay from vertex k to k+1, the inner (yard) face, the gallery floors between
      for (const [r, mat, out] of [[RO, wallM, 1], [RY, plaster, -1]]) {
        const [ax, az] = V(k, r), [cx, cz] = V(k + 1, r), L = Math.hypot(cx - ax, cz - az), mx = (ax + cx) / 2, mz = (az + cz) / 2, ry = Math.atan2(mx * out, mz * out);
        const put = (m2, w, h, y, o, d, t = 0) => b.box(m2, w, h, d, mx + Math.cos(-ry) * t + Math.sin(ry) * o, y, mz + Math.sin(-ry) * t + Math.cos(ry) * o, ry);
        if (out > 0) {
          put(wallM, L + 0.05, EV, 0, -0.15, 0.3);
          for (const y of [0, 3.9, 7.3, 9.6]) put(oak, L + 0.1, 0.32, y, 0.05, 0.22);      // sill beam, storey rails, wall plate
          put(oak, 0.34, EV, 0, 0.06, 0.26, -L / 2);                                       // the corner post
          for (const [y, nl] of [[4.9, 3], [8.1, 3]]) { put(leaded, 1.6, 0.9, y, 0.02, 0.05); for (let i = 1; i < nl; i++) put(oak, 0.06, 0.9, y, 0.08, 0.05, -0.8 + i * 1.6 / nl); }   // small leaded windows
          if (k % 5 === 2) put(M.dark, 1.4, 2.4, 0, 0.02, 0.06);                         // a yard door in the ground storey
        } else {
          // the galleries seen from the yard: open bays with balusters at each level, posts, the rails
          for (const [y0, h] of [[0.5, 3.0], [3.9, 3.0], [7.3, 2.5]]) { put(gallery, L - 0.4, h, y0, -0.9, 0.05); put(oakIn, L, 0.12, y0 + 0.95, 0.0, 0.14);
            for (let t = -L / 2 + 0.25; t < L / 2; t += 0.32) put(oakIn, 0.07, 0.9, y0 + 0.05, 0.0, 0.07, t); }
          put(oakIn, 0.3, EV, 0, 0, 0.3, -L / 2); for (const y of [3.75, 7.15, 9.7]) put(oakIn, L, 0.3, y, 0, 0.4);
        }
      }
    }
    for (const y of [3.8, 7.2]) { const fl = new THREE.RingGeometry(RY, RO, n, 1); fl.rotateX(-Math.PI / 2); fl.translate(0, y, 0); b.add(oakIn, fl); }
    // the thatch: from the eaves past the outer wall up to the ridge and down to the yard edge
    b.add(thatch, new THREE.LatheGeometry([[RO + 0.9, EV - 0.3], [RO - 2.4, 14.0], [RY + 1.8, 14.0], [RY - 0.6, EV + 0.6]].map(([r, y]) => new THREE.Vector2(r, y)), n));
    b.add(thatch, new THREE.LatheGeometry([[RY - 0.6, EV + 0.6], [RY - 0.6, EV + 0.2], [RO + 0.9, EV - 0.5], [RO + 0.9, EV - 0.3]].map(([r, y]) => new THREE.Vector2(r, y)), n));
    { const yd = new THREE.CircleGeometry(RY, n); yd.rotateX(-Math.PI / 2); yd.translate(0, 0.04, 0); b.add(M.stone || plaster, yd); }
    // the stair turrets on the east and on the river side: timber-framed blocks with their gables
    for (const [x, z] of [[19.6, 4.3], [-1.9, -19.7]]) { const a = Math.atan2(x, z), r = Math.hypot(x, z) - 1.0;
      const tx = Math.sin(a) * r, tz = Math.cos(a) * r; b.box(wallM, 5.8, 12.0, 3.4, tx, 0, tz, a + Math.PI / 2);
      for (const y of [0, 3.9, 7.8, 11.7]) b.box(oak, 6.0, 0.3, 3.6, tx, y, tz, a + Math.PI / 2);
      const rf = new THREE.ConeGeometry(3.4, 2.4, 4); rf.rotateY(Math.PI / 4); rf.scale(1.25, 1, 0.75); rf.rotateY(a + Math.PI / 2); rf.translate(tx, 13.2, tz); b.add(thatch, rf); }
    { const [x, z] = [-1.9 * 1.25, -19.7 * 1.25]; b.cyl(oak, 0.12, 0.08, 9, x, 13, z, 6); }   // the flagpole by the north turret
    // the stage in the south-west sector, facing north-east
    const sg = new THREE.Group(); sg.rotation.y = Math.atan2(-0.77, 0.64); g.add(sg); const s = new Build();
    s.box(oakIn, 13.7, 1.45, 10.5, 0, 0, 4.25);                                     // the platform
    for (const x of [-4.45, 4.45]) { s.box(plaster, 1.3, 1.6, 1.3, x, 1.45, 2.15); s.cyl(boxMat({ color: mix(P.text, P.peach, 0.35), rough: 0.4, bump: 0, pat: 'plaster' }), 0.42, 0.5, 6.1, x, 3.05, 2.15, 16); s.box(oakIn, 1.2, 0.6, 1.2, x, 9.1, 2.15); }
    s.box(oakIn, 10.6, 1.0, 10.4, 0, 8.4, 4.6);                                     // the heavens
    { const hv = new THREE.PlaneGeometry(10, 9.8); hv.rotateX(Math.PI / 2); hv.translate(0, 8.38, 4.6); s.add(lit(mix(P.blue, P.mauve, 0.4), 0.15), hv); }   // the painted zodiac underside
    // the stage roof: thatched like the galleries, eaves at 10 m and its ridge at 15 m, the gable towards the yard closed
    // by a plastered, timber-framed triangle; it runs back into the gallery thatch
    ridgeZ(s, thatch, -1.0, 11.5, 11.8, 10.0, 5.0, 0);
    { const sh = new THREE.Shape(); sh.moveTo(-5.6, 0); sh.lineTo(5.6, 0); sh.lineTo(0, 4.7); sh.closePath(); const gb = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false }); gb.translate(0, 10.0, -0.7); s.add(plaster, gb);
      for (const x of [-2.8, 0, 2.8]) s.box(oak, 0.22, 4.7 - Math.abs(x) * 0.84, 0.1, x, 10.0, -0.75); s.box(oak, 11.2, 0.25, 0.12, 0, 10.0, -0.75); }
    // the frons scenae: red and gold painted wall with three entrances and the lords' rooms above
    const fsM = lit(mix(P.red, P.maroon, 0.5).lerp(P.crust, 0.2), 0.3); fsM.color = mix(P.red, P.maroon, 0.5).lerp(P.crust, 0.2);
    s.box(fsM, 13.4, 8.4, 0.4, 0, 1.45, 9.6);
    for (const x of [-4.2, 0, 4.2]) s.box(M.dark, x ? 1.4 : 2.2, 3.0, 0.1, x, 1.45, 9.36);
    for (let x = -5.5; x <= 5.6; x += 1.1) s.box(M.gold, 0.18, 2.4, 0.15, x, 5.4, 9.36);
    s.box(M.gold, 13.4, 0.25, 0.2, 0, 4.9, 9.35);
    s.done(sg);
    b.done(g);
    SIGHTS.globe = { at: [1788.55, -1044.16], y: 8 };
    PLACES.globe = new THREE.Vector3(1788.55, 10, -1044.16);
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
    const cream = boxMat({ map: tex('mi6_cream'), tile: [12, 16], color: mix(mix(P.text, P.yellow, 0.5), P.peach, 0.22).lerp(P.text, 0.3), rough: 0.85, bump: 0.02, pat: 'texwin', emissive: warm });   // generated facade: cream precast, deep green windows
    const glass = boxMat({ map: tex('mi6_glass'), tile: [21, 12], color: mix(P.teal, P.green, 0.3).lerp(P.text, 0.35), metal: 0.6, rough: 0.15, bump: 0, pat: 'texglass', emissive: warm });   // generated curtain wall
    cream.userData.k = 0.8; glass.userData.k = 0.3; live.windowMats.push(cream, glass);   // the green glass stays dark at night
    const plain = boxMat({ map: tex('mi6_plain'), tile: [6, 9.6], color: mix(mix(P.text, P.yellow, 0.5), P.peach, 0.22).lerp(P.o2, 0.12), rough: 0.85, bump: 0.02 });   // the towers' blank precast (generated texture)
    live.flood.push([cream, 0.3], [plain, 0.32]);   // warm floodlight on the cream stone
    const red = boxMat({ color: mix(P.red, P.maroon, 0.5).lerp(P.s1, 0.2), rough: 0.5, metal: 0.2, bump: 0 });
    const dark = boxMat({ color: mix(P.crust, P.teal, 0.2), rough: 0.6, bump: 0 });
    // storeys of about 4 m; the map's level counts are low against the photos on the land side and the towers
    const SH = 4.0, bw = new Build(), OVR = { 437386249: 11, 437386248: 12, 437386258: 13, 437386265: 13, 437386257: 15, 437386254: 15 };
    for (const p of L.parts) if (OVR[p.id]) p.lv = OVR[p.id];
    // a part: walls from the ground to each corner's height, and its top (flat, or a glazed slope)
    const part = (pts, hAt, wallMat, topMat) => {
      const n = pts.length;
      const pos = [], push = (x, y, z) => pos.push(x, y, z);
      let A2 = 0; for (let i = 0; i < n; i++) { const a = pts[i], c = pts[(i + 1) % n]; A2 += a[0] * c[1] - c[0] * a[1]; }   // the winding decides which side is out (a centroid test fails on L-shaped parts)
      for (let i = 0; i < n; i++) {
        const a = pts[i], c = pts[(i + 1) % n], ha = hAt(a), hc = hAt(c);
        const out = A2 < 0;   // [a, c, c up] faces outward for a clockwise ring (x east, z south)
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
        // the stepped cascades beside the towers: five storey-high stairs falling away from them, their risers glazed green
        const b = p.dir * rad, dx = Math.sin(b), dz = -Math.cos(b), px = -dz, pz = dx, s = p.pts.map((q) => q[0] * dx + q[1] * dz), s0 = Math.min(...s), s1 = Math.max(...s);
        const w = p.pts.map((q) => q[0] * px + q[1] * pz), w0 = Math.min(...w), w1 = Math.max(...w), n = 5, H = 5 * SH;
        const clip = (poly, sx, sz, c) => { const o = []; for (let i = 0; i < poly.length; i++) { const P = poly[i], Q = poly[(i + 1) % poly.length], fp = P[0] * sx + P[1] * sz - c, fq = Q[0] * sx + Q[1] * sz - c;
          if (fp >= 0) o.push(P); if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); o.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); } } return o; };
        for (let k = 0; k < n; k++) { const sa = s0 + (s1 - s0) * k / n, sb = s0 + (s1 - s0) * (k + 1) / n, y = yw + H * (1 - k / n);
          const band = clip(clip(p.pts, dx, dz, sa), -dx, -dz, -sb); if (band.length > 2) part(band, () => y, cream, cream);
          if (k < n - 1) { const yl = yw + H * (1 - (k + 1) / n), wm = (w0 + w1) / 2; bw.box(glass, w1 - w0 - 1.2, y - yl - 0.6, 0.3, sb * dx + wm * px + dx * 0.2, yl + 0.1, sb * dz + wm * pz + dz * 0.2, Math.atan2(-pz, px)); } }
      } else if (p.roof === 'atrium') part(p.pts, () => yw - 0.4, cream, glass);   // a glazed atrium between the blocks
      else part(p.pts, () => yw, p.green ? glass : ([437386257, 437386254, 1429872149, 1429872148, 1429872158].includes(p.id) ? plain : cream), cream);
      if (p.id === 437386257 || p.id === 437386254) towers.push(p);
      // the terraces' parapets: small square merlons along the cream edges
      if (!p.green && p.lv <= 9 && p.roof !== 'skillion' && p.roof !== 'atrium') for (let i = 0; i < p.pts.length; i++) {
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
      const b = new Build(), HT = 15 * SH, byId = (id) => L.parts.find((p) => p.id === id);
      const fit = (pts) => { let sx = 0, sz = 0; for (const q of pts) { sx += q[0]; sz += q[1]; } const mx = sx / pts.length, mz = sz / pts.length;   // a circle through the points (least squares)
        let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0; for (const [x, z] of pts) { const u = x - mx, v = z - mz; suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
        const det = suu * svv - suv * suv, uc = ((suuu + suvv) / 2 * svv - (svvv + svuu) / 2 * suv) / det, vc = ((svvv + svuu) / 2 * suu - (suuu + suvv) / 2 * suv) / det;
        return [toL([mx + uc, mz + vc]), Math.sqrt(uc * uc + vc * vc + (suu + svv) / pts.length)]; };
      // ---- the twin towers: grooved cream shafts with the Aztec setbacks on their river faces, slotted parapets, stepped tops
      for (const t of towers) {
        const [u0, u1, v0, v1] = bb(t), cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, W = u1 - u0, D = v1 - v0;
        b.box(plain, W - 1.4, 2.0, D - 1.4, cu, HT, cv); b.box(plain, W - 3.0, 1.6, D - 3.0, cu, HT + 2.0, cv);   // the stepped top
        for (const [d, y] of [[2.6, 0.62], [1.4, 0.78]]) b.box(plain, W + 0.4, y * HT, d, cu, 0, v0 - d / 2 + 0.05);   // the river face's setbacks (v0: toward the river)
        b.box(plain, W - 2.2, 1.0, 3.2, cu, 0.62 * HT, v0 - 1.6); b.box(plain, W - 2.2, 1.0, 2.0, cu, 0.78 * HT, v0 - 1.0);
        for (const s of [-1, 1]) {
          for (let k = -2; k <= 2; k++) b.box(dark, 0.45, HT - 26, 0.12, cu + k * W / 6, 24, cv + s * (D / 2 + 0.03));     // grooves
          for (let k = -2; k <= 2; k++) b.box(dark, 0.12, HT - 26, 0.45, cu + s * (W / 2 + 0.03), 24, cv + k * D / 6);
          for (let k = -2.5; k <= 2.5; k++) b.box(dark, 0.6, 0.6, 0.1, cu + k * W / 6.5, HT - 1.2, cv + s * (D / 2 + 0.05));   // the parapet's square holes
          for (let k = -2.5; k <= 2.5; k++) b.box(dark, 0.1, 0.6, 0.6, cu + s * (W / 2 + 0.05), HT - 1.2, cv + k * D / 7);
        }
        // the white lattice cage on the land half of the roof: six posts, four rings, the dishes inside, a whip on top
        const mu = cu, mv = cv + D / 4, y0 = HT + 3.6, white = M.steel;
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; strut(b, white, V3(mu + Math.cos(a) * 2.4, y0, mv + Math.sin(a) * 2.4), V3(mu + Math.cos(a) * 2.2, y0 + 11, mv + Math.sin(a) * 2.2), 0.09, 0.09, 4); }
        for (let r = 0; r < 4; r++) { const g = new THREE.TorusGeometry(2.35 - r * 0.05, 0.08, 4, 18); g.rotateX(Math.PI / 2); g.translate(mu, y0 + 1 + r * 3.2, mv); b.add(white, g); }
        for (const [a, y] of [[0.6, 4], [2.4, 6.5], [4.2, 9]]) { const d = new THREE.CylinderGeometry(0.7, 0.2, 0.5, 12); d.rotateZ(Math.PI / 2); d.rotateY(a); d.translate(mu + Math.cos(a) * 1.3, y0 + y, mv + Math.sin(a) * 1.3); b.add(white, d); }
        strut(b, white, V3(mu, y0 + 11, mv), V3(mu, y0 + 16, mv), 0.06, 0.03, 4);
      }
      // ---- the drum in front of the towers' slot: green glass between cream piers under a crown of radiating fins
      const DRUM = byId(1429872149);
      { const tv0 = Math.min(...towers.map((t) => bb(t)[2])), dp = DRUM ? DRUM.pts.filter((q) => toL(q)[1] < tv0 - 0.8) : [], [[dcu, dcv], DR0] = dp.length > 3 ? fit(dp) : [[0, tv0 - 6], 6], DR = Math.min(7, Math.max(4.5, DR0)), DV = dcv, y0 = 6 * SH, y1 = 9 * SH;
        // a clean half drum of its own over the map part: plain precast, eleven tall windows between flat pilasters, a band at mid height
        const half = (r, h, y, mat, open = false) => { const g = new THREE.CylinderGeometry(r, r, h, 48, 1, open, Math.PI / 2, Math.PI); g.translate(dcu, y + h / 2, DV); b.add(mat, g); };
        half(DR + 0.1, y1 - y0, y0, plain, true);
        for (let a = 105; a <= 255; a += 15) { const r = a * rad, sn = Math.sin(r), cs = Math.cos(r), h = y1 - y0 - 2.4;
          const w = new THREE.PlaneGeometry(1.25, h); w.translate(0, h / 2, 0); w.rotateY(r); w.translate(dcu + sn * (DR + 0.14), y0 + 1.2, DV + cs * (DR + 0.14)); b.add(glass, w);
          if (a < 255) { const q = r + 7.5 * rad; b.box(plain, 0.55, y1 - y0, 0.4, dcu + Math.sin(q) * (DR + 0.25), y0, DV + Math.cos(q) * (DR + 0.25), q); } }
        half(DR + 0.32, 0.45, (y0 + y1) / 2 - 0.2, plain); half(DR + 0.45, 0.9, y0, plain); half(DR + 0.7, 0.9, y1, plain);   // band, sill, cornice
        // the crown: evenly spaced radial blades on the cornice, tied by a thin ring at their tips
        for (let a = 95; a <= 265; a += 10) { const r = a * rad; b.box(plain, 0.22, 3.0, 1.6, dcu + Math.sin(r) * (DR - 0.2), y1 + 0.9, DV + Math.cos(r) * (DR - 0.2), r); }
        half(DR + 0.6, 0.3, y1 + 3.6, plain, true); half(DR - 0.9, 0.3, y1 + 3.6, plain, true);
      }
      // ---- the river portico: the balcony slab across its top, the dark glazed opening and Farrell's single red column
      const POR = byId(1429872159);
      if (POR) { const [u0, u1, v0] = bb(POR), cu = (u0 + u1) / 2, yt = 5 * SH;
        b.box(cream, u1 - u0 + 2, 0.7, 3.0, cu, yt - 0.7, v0 - 1.0);                                  // the balcony
        for (let x = u0; x <= u1 + 0.01; x += 0.9) b.box(cream, 0.18, 1.0, 0.18, x, yt, v0 - 2.3);   // its balusters
        b.box(cream, u1 - u0 + 2, 0.2, 0.3, cu, yt + 1.0, v0 - 2.3);
        b.box(glass, 9, SH - 0.8, 0.3, cu + 1.5, yt - SH, v0 + 0.2);                                     // the glazed opening
        const c = new THREE.CylinderGeometry(0.95, 0.5, SH - 0.7, 16); c.translate(cu + 1.5, yt - SH / 2 - 0.35, v0 - 1.2); b.add(red, c);
        for (const s of [-1, 1]) for (let k = 0; k < 3; k++) b.box(cream, 1.6, (3 - k) * SH * 0.5, 1.6, cu + s * (4.6 + k * 1.6), yt - 1.5 * SH, v0 - 0.6);   // the stepped cheeks
      }
      // ---- the corner drums of the river wings: two rows of windows and a loggia of slender columns round a glass drum
      for (const id of [1429872148, 1429872158]) { const P = byId(id); if (!P) continue; const [[cu, cv], R0] = fit(P.pts.slice(1, -1)), R = Math.min(8.5, Math.max(6, R0)), H = 4 * SH;
        b.cyl(plain, R + 0.08, R + 0.08, H, cu, 0, cv, 48); b.cyl(plain, R + 0.45, R + 0.45, 0.7, cu, H, cv, 48); b.cyl(plain, R + 0.3, R + 0.3, 0.5, cu, 4.2 + 2.4 + 0.6, cv, 48);   // drum, cornice, band
        for (let row = 0; row < 2; row++) for (let a = 0; a < 360; a += 22.5) { const r = a * rad, x = cu + Math.sin(r) * (R + 0.14), z = cv + Math.cos(r) * (R + 0.14);
          const w = new THREE.PlaneGeometry(1.4, row ? 1.8 : 2.4); w.translate(0, (row ? 1.8 : 2.4) / 2, 0); w.rotateY(r); w.translate(x, 4.2 + row * 4.4 + (row ? 0.6 : 0), z); b.add(glass, w); }
        b.cyl(glass, R - 1.2, R - 1.2, SH, cu, H + 0.7, cv, 32);
        for (let a = 0; a < 360; a += 15) { const r = a * rad; b.cyl(plain, 0.28, 0.28, SH, cu + Math.sin(r) * (R - 0.3), H + 0.7, cv + Math.cos(r) * (R - 0.3), 8); }
        b.cyl(plain, R + 0.2, R + 0.2, 0.6, cu, H + 0.7 + SH, cv, 48); }
      // ---- the land face: the comb of tall narrow windows on the outer masses, two full-height glass slots, the glazed prow
      const LR = byId(437386249), BK = byId(437386248);
      // the land face is the map outline's edges that look toward the land (+v): the front range is a notched U, so every
      // piece is set on the wall it belongs to, never in front of a recess
      const inP = (pts, u, v) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [ui, vi] = pts[i], [uj, vj] = pts[j];
        if ((vi > v) !== (vj > v) && u < (uj - ui) * (v - vi) / (vj - vi) + ui) c = !c; } return c; };
      if (LR) { const lp = LR.pts.map(toL), y = 7 * SH, HL = LR.lv * SH, faces = [];
        for (let i = 0; i < lp.length; i++) { const P = lp[i], Q = lp[(i + 1) % lp.length], du = Q[0] - P[0], dv = Q[1] - P[1], um = (P[0] + Q[0]) / 2, vm = (P[1] + Q[1]) / 2;
          if (Math.abs(du) > 3 && Math.abs(dv) < 0.25 * Math.abs(du) && !inP(lp, um, vm + 0.6) && inP(lp, um, vm - 0.6)) faces.push([Math.min(P[0], Q[0]), Math.max(P[0], Q[0]), vm]); }
        let prow = null;
        for (const [a, c, v] of faces) {
          if (a < -2 && c > 2) prow = [v, a, c];
          // the comb: a cream ledge with short upright fins at the seventh floor, on the outer masses
          const s0 = a < -2 && c > 2 ? null : [a + 1.5, c - 1.5];
          if (s0 && s0[1] - s0[0] > 4) { b.box(plain, s0[1] - s0[0], 0.35, 1.3, (s0[0] + s0[1]) / 2, y - 0.35, v + 0.6);
            for (let x = s0[0] + 0.4; x <= s0[1] - 0.3; x += 1.5) b.box(plain, 0.3, 3.0, 1.1, x, y, v + 0.55); }
        }
        if (prow) { const [v, a, c] = prow, H = HL + 6;
          // the central faceted glass bay of the land face (P06, P18): three facets from the pavement to above the range, cream piers beside it
          const g = new THREE.CylinderGeometry(5.6, 5.6, H, 3, 1, false, -Math.PI / 2, Math.PI); g.translate(0, H / 2, v - 1.2); b.add(glass, g);
          const top = new THREE.CylinderGeometry(5.9, 5.9, 0.6, 3, 1, false, -Math.PI / 2, Math.PI); top.translate(0, H + 0.3, v - 1.2); b.add(plain, top);
          for (const sd of [-1, 1]) { b.box(plain, 1.6, H + 1, 2.2, sd * 6.4, 0, v + 0.4);
            // the two narrow full-height glass slots that split the range into three cream masses
            const xs = sd * Math.min(15, (sd < 0 ? -a : c) - 3); if (Math.abs(xs) > 9) { b.box(glass, 3.0, HL - 1, 0.6, xs, 0.5, v + 0.25); b.box(plain, 0.7, HL, 1.2, xs - 1.85, 0, v + 0.3); b.box(plain, 0.7, HL, 1.2, xs + 1.85, 0, v + 0.3); } }
        }
      }
      // ---- the goal-post masts on the green glass blocks
      const topGreen = [-1, 1].map((sd) => L.parts.filter((p) => p.green && Math.sign((bb(p)[0] + bb(p)[1]) / 2) === sd).sort((a, c) => c.lv - a.lv)[0]).filter(Boolean);
      for (const p of topGreen) { const [u0, u1, v0, v1] = bb(p), uo = Math.abs(u0) > Math.abs(u1) ? u0 + 2 : u1 - 2, vv = (v0 + v1) / 2, y = p.lv * SH;
        for (const d of [-1.6, 1.6]) strut(b, M.steel, V3(uo, y, vv + d), V3(uo, y + 9, vv + d * 0.8), 0.1, 0.07, 4);
        for (const h of [5.5, 8.6]) b.box(M.steel, 0.12, 0.12, 3.2, uo, y + h, vv);
        for (const v of [v0, v1]) b.box(plain, 1.8, p.lv * SH + 3, 1.8, Math.abs(u0) > Math.abs(u1) ? u0 : u1, 0, v); }   // the cream pylons at the ends
      b.done(G);
    }
    SIGHTS.mi6 = { at: [L.x, L.z], y: 25, pts: L.pts, h: 58 }; PLACES.mi6 = new THREE.Vector3(L.x, 30, L.z);
  } else if (L) { SIGHTS.mi6 = { at: [L.x, L.z], y: 25, pts: L.pts, h: 58 }; PLACES.mi6 = new THREE.Vector3(L.x, 30, L.z); }
}
// ---------------------------------------------------------------------------------------------- Fallow and Kawan, by hand
// a sign drawn on a canvas: bg colour, then [text, x (0..1), font, colour, align] items; lit after dark (k)
function signMat(w, h, bg, items, k = 0.8, draw = null) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  for (const [t, x, font, col, al = 'center'] of items) { g.font = font; g.fillStyle = col; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, x * w, h / 2); }
  if (draw) draw(g, w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.5 });
  m.userData.k = k; live.windowMats.push(m); return m;
}
// a plane of w × h facing +z, its foot at y
function panel(b, mat, w, h, x, y, z, ry = 0) { const g = new THREE.PlaneGeometry(w, h); g.translate(0, h / 2, 0); g.rotateY(ry); g.translate(x, y, z); b.add(mat, g); }
const warmIn = (k = 0.9, dark = 0) => { const m = new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.peach, 0.4).lerp(P.crust, dark), roughness: 0.3, emissive: mix(P.yellow, P.peach, 0.3), emissiveIntensity: 0 }); m.userData.k = k; live.windowMats.push(m); return m; };

// Fallow: 2 St James's Market (Make Architects 2016), an island block of 8 storeys; ribbons of Portland stone with
// grooves that bulge and kink round rounded corners, glass ribbons behind slim horizontal fins, the top floor set back,
// the ground floor a dark bronze shopfront; Fallow on the north corner under a black fascia with gilt FALLOW / ST JAMES,
// corten planters and a terrace. At night warm LED lines trace every stone band (research_venues, fal00–fal05)
{
  const F = LM["2 St James's Market"];
  if (F && F.pts) {
    const b = new Build(), cx = F.pts.reduce((a, p) => a + p[0], 0) / F.pts.length, cz = F.pts.reduce((a, p) => a + p[1], 0) / F.pts.length;
    // round the corners: Chaikin on the mapped ring, then even points along it
    let R = F.pts.map((p) => [p[0], p[1]]);
    for (let it = 0; it < 4; it++) { const o = []; for (let i = 0; i < R.length; i++) { const a = R[i], c = R[(i + 1) % R.length]; o.push([a[0] * 0.75 + c[0] * 0.25, a[1] * 0.75 + c[1] * 0.25], [a[0] * 0.25 + c[0] * 0.75, a[1] * 0.25 + c[1] * 0.75]); } R = o; }
    let area = 0; for (let i = 0; i < R.length; i++) { const a = R[i], c = R[(i + 1) % R.length]; area += a[0] * c[1] - c[0] * a[1]; }
    const sg = Math.sign(area);
    const nrm = R.map((p, i) => { const a = R[(i + R.length - 1) % R.length], c = R[(i + 1) % R.length]; const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz) || 1; return [sg * dz / L, -sg * dx / L]; });
    const per = []; let acc = 0; for (let i = 0; i < R.length; i++) { per.push(acc); const c = R[(i + 1) % R.length]; acc += Math.hypot(c[0] - R[i][0], c[1] - R[i][1]); }
    const ring = (d) => R.map((p, i) => [p[0] + nrm[i][0] * d(i, per[i] / acc), p[1] + nrm[i][1] * d(i, per[i] / acc)]);
    const slab = (mat, pts, y0, y1) => { const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))); const e = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 }); e.rotateX(-Math.PI / 2); e.translate(0, y0, 0); b.add(mat, e); };
    const stone = boxMat({ map: tex('stp_portland'), tile: [4, 4], color: mix(P.text, P.yellow, 0.18), rough: 0.75, bump: 0.02 });
    const groove = new THREE.MeshStandardMaterial({ color: mix(P.o1, P.peach, 0.25), roughness: 0.5, metalness: 0.6 });
    const glassF = towerGlass(mix(P.s1, P.teal, 0.2), { mull: 1.5, floor: 3.75, lit: 0.6, fin: 0.04 });
    const bronze = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.peach, 0.18), roughness: 0.45, metalness: 0.6 });
    const led = new THREE.MeshStandardMaterial({ color: mix(P.text, P.peach, 0.2), emissive: mix(P.yellow, P.text, 0.5), emissiveIntensity: 0 }); led.userData.k = 1.4; live.windowMats.push(led);
    const shop = warmIn(0.9, 0.82);
    const G0 = 5.5, FH = 3.75;
    slab(shop, ring(() => -1.0), 0, 4.2);                       // the shop glazing, set back under the first band
    { const mr = ring(() => -0.95); for (let i = 0; i < mr.length; i += 3) b.box(bronze, 0.14, 4.2, 0.14, mr[i][0], 0, mr[i][1]); }   // its bronze mullions
    slab(bronze, ring(() => -0.4), 4.2, G0);                    // the dark fascia band
    for (let f = 0; f < 7; f++) {
      const y = G0 + f * FH, top = f === 6, set = top ? -2.6 : 0;
      // each stone band bulges and kinks: an offset that waves along the perimeter, shifting from floor to floor
      const wave = (i, s) => set + 0.35 + 0.55 * Math.sin(s * Math.PI * 2 * 3 + f * 0.7) * Math.sin(s * Math.PI * 2 * 1 + 0.4);
      const band = ring(wave);
      slab(stone, band, y, y + 1.5);
      for (const gy of [0.45, 0.95]) slab(groove, ring((i, s) => wave(i, s) + 0.03), y + gy, y + gy + 0.06);   // the metal inlays in the grooves
      slab(glassF, ring(() => set - 0.6), y + 1.5, y + FH);
      for (const fy of [2.3, 3.0]) slab(groove, ring((i, s) => wave(i, s) * 0.5 - 0.1), y + fy, y + fy + 0.05);   // the slim fins in front of the glass
      // the LED line along the band's lower edge
      const pts3 = band.map(([x, z]) => new THREE.Vector3(x, y + 0.02, z));
      b.add(led, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts3, true), pts3.length, 0.05, 4, true));
    }
    const yTop = G0 + 7 * FH;
    slab(stone, ring((i, s) => -2.6 + 0.35 + 0.55 * Math.sin(s * Math.PI * 6 + 4.9)), yTop, yTop + 1.0);   // the wavy parapet cap
    slab(M.roof || stone, ring(() => -4.5), yTop, yTop + 0.4);
    for (let i = 0; i < 4; i++) b.cyl(M.steel, 0.08, 0.08, 4 + i % 2 * 2, cx + i * 1.2 - 2, yTop, cz, 5);   // the antennas
    // Fallow on the north corner: the mapped corner nearest north (-z)
    const ni = F.pts.reduce((k, p, i) => (p[1] < F.pts[k][1] ? i : k), 0);
    const signF = signMat(512, 128, '#15161c', [['FALLOW', 0.5, 'bold 88px Georgia, serif', '#f0cc6c']], 1.0);
    const plant = boxMat({ color: mix(P.peach, P.red, 0.35).lerp(P.o0, 0.3), rough: 0.9 });
    const leaf = new THREE.MeshStandardMaterial({ color: mix(P.green, P.teal, 0.25).lerp(P.s0, 0.3), roughness: 0.9, flatShading: true });
    for (const dir of [-1, 1]) {
      // the long edge leaving the corner on that side
      let j = ni, k2 = (ni + dir + F.pts.length) % F.pts.length;
      while (Math.hypot(F.pts[k2][0] - F.pts[j][0], F.pts[k2][1] - F.pts[j][1]) < 6) { j = k2; k2 = (k2 + dir + F.pts.length) % F.pts.length; }
      const A = F.pts[j], C = F.pts[k2], L = Math.hypot(C[0] - A[0], C[1] - A[1]), ux = (C[0] - A[0]) / L, uz = (C[1] - A[1]) / L;
      let nx = uz, nz = -ux; if ((A[0] + nx - cx) * nx + (A[1] + nz - cz) * nz < 0) { nx = -nx; nz = -nz; }
      const ry = Math.atan2(nx, nz), at = (t, o) => [A[0] + ux * t + nx * o, A[1] + uz * t + nz * o];
      const [sx, sz] = at(7, 0.05); panel(b, signF, 7.2, 1.8, sx, 4.25, sz, ry);
      for (let t = 3; t < 15; t += 2.6) { const [px, pz] = at(t, 2.2); b.cyl(plant, 0.45, 0.4, 1.1, px, 0, pz, 10); const s = new THREE.IcosahedronGeometry(0.9 + (t % 3) * 0.15, 0); s.translate(px, 2.1, pz); b.add(leaf, s); }
    }
    b.done(WEST);
  }
}

// Kawan by Uncle Roger, 12 Macclesfield Street (Chinatown): a 19th-century house of four storeys in pale blue-grey painted
// brick with dark-framed sashes; on the ground floor a glossy red shopfront with pilasters and capitals, the fascia with
// KAWAN, the white 友 logo and BY UNCLE ROGER; sage-green frames and four tall panes into a warm yellow room with
// pendant lamps and red neon, a green panel below; the door with No. 12 on the right up three steps. To the north the
// Horse and Dolphin Yard gate under its own red fascia and a red Chinese lattice; to the south No. 13, dark grey with gold
// characters. Red bollards with gold balls and the red-and-green Chinatown dragon railing on the pavement (user photo)
{
  const K = LM['12 Macclesfield Street'], K13 = LM['13 Macclesfield Street'];
  // a house front: the group's origin at the middle of the mapped street edge A→B (left → right seen from the street)
  const frontOf = (pts) => { const [A, B] = [pts[1], pts[0]], L = Math.hypot(B[0] - A[0], B[1] - A[1]), ux = (B[0] - A[0]) / L, uz = (B[1] - A[1]) / L;
    const g = new THREE.Group(); g.position.set((A[0] + B[0]) / 2, 0, (A[1] + B[1]) / 2); g.rotation.y = Math.atan2(-uz, ux); WEST.add(g); return [g, L]; };
  const flat = (pts) => pts.flat();
  const brick = boxMat({ map: tex('tate_brick'), tile: [3, 3], color: mix(P.text, P.sky, 0.35).lerp(P.s2, 0.15), rough: 0.85, bump: 0.02 });
  const red = new THREE.MeshStandardMaterial({ color: mix(P.red, P.maroon, 0.4).lerp(P.crust, 0.3), roughness: 0.25, metalness: 0.1 });
  const sage = new THREE.MeshStandardMaterial({ color: mix(P.green, P.text, 0.35).lerp(P.teal, 0.1), roughness: 0.5 });
  const frame = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.4), roughness: 0.6 });
  const gold = M.gold, H = 14;
  const sash = (b, x, y) => { b.box(frame, 1.25, 1.9, 0.12, x, y, 0.02); b.box(winMat(1, Math.random() < 0.35), 1.05, 1.7, 0.05, x, y + 0.1, 0.06); b.box(frame, 1.05, 0.06, 0.1, x, y + 0.95, 0.1); b.box(M.stone || frame, 1.4, 0.12, 0.25, x, y - 0.12, 0.1); };
  if (K && K.pts) {
    const b0 = new Build(); extr(b0, brick, flat(K.pts), 0, H); b0.done(WEST);
    const [g, L] = frontOf(K.pts), b = new Build(), x0 = -L / 2, yard = 2.8, sx0 = x0 + yard, sw = L - yard;   // sx0..: Kawan's shopfront
    // the upper floors: dark-framed sashes, a cornice and parapet
    for (let f = 0; f < 3; f++) for (const x of [sx0 + sw * 0.2, sx0 + sw * 0.55, x0 + yard * 0.5, sx0 + sw * 0.88].slice(0, f === 0 ? 4 : 3)) sash(b, x, 5.4 + f * 3.0);
    b.box(frame, L, 0.3, 0.35, 0, H - 0.6, 0.15); b.box(brick, L, 0.8, 0.3, 0, H - 0.3, 0);
    // Kawan's red shopfront: pilasters with capitals, the fascia sign, the cornice
    const fas = signMat(1024, 160, '#c4161c', [['KAWAN', 0.17, 'bold 78px Arial, sans-serif', '#ffffff'], ['BY UNCLE ROGER', 0.84, 'bold 30px Arial, sans-serif', '#ffffff']], 0.9,
      (c, w, h) => { c.strokeStyle = '#ffffff'; c.lineWidth = 10; c.lineCap = 'round'; const m = w / 2;   // the 友-like logo
        c.beginPath(); c.moveTo(m - 55, 45); c.lineTo(m + 55, 45); c.moveTo(m - 10, 20); c.lineTo(m - 35, 120); c.moveTo(m - 30, 80); c.lineTo(m + 40, 80); c.lineTo(m - 20, 135); c.moveTo(m - 5, 100); c.lineTo(m + 45, 135); c.stroke(); });
    for (const x of [sx0 + 0.3, x0 + L - 0.3]) { b.box(red, 0.6, 4.4, 0.35, x, 0, 0.18); b.box(red, 0.8, 0.5, 0.45, x, 4.4, 0.22); }
    panel(b, fas, sw - 0.9, 1.2, sx0 + sw / 2, 3.25, 0.36); b.box(red, sw, 0.25, 0.55, sx0 + sw / 2, 4.45, 0.27); b.box(red, sw, 0.15, 0.4, sx0 + sw / 2, 3.1, 0.2);
    // sage frames, the green panel, four tall lit panes; the door on the right with No. 12 and three steps
    const pw = (sw - 0.6 - 1.6) / 4, room = warmIn(1.0);
    b.box(sage, sw - 0.6, 0.8, 0.2, sx0 + 0.3 + (sw - 0.6) / 2, 0, 0.1);
    for (let i = 0; i < 4; i++) { const x = sx0 + 0.6 + pw * (i + 0.5); b.box(room, pw - 0.18, 2.2, 0.05, x, 0.8, 0.03); }
    for (let i = 0; i <= 4; i++) b.box(sage, 0.12, 2.3, 0.2, sx0 + 0.6 + pw * i, 0.8, 0.1);
    b.box(sage, sw - 0.6, 0.12, 0.2, sx0 + 0.3 + (sw - 0.6) / 2, 3.0, 0.1);
    const dx = x0 + L - 1.4; b.box(sage, 1.3, 2.9, 0.18, dx, 0.3, 0.06); b.box(room, 0.9, 2.3, 0.05, dx, 0.6, 0.16);
    for (let s = 0; s < 3; s++) b.box(M.stone || frame, 1.6, 0.15, 0.9 - s * 0.3, dx, s * 0.15, 0.45 + (0.9 - s * 0.3) / 2);
    const no = signMat(64, 64, '#2a2f38', [['12', 0.5, 'bold 34px Arial', '#e8e0c8']], 0.3); panel(b, no, 0.25, 0.25, x0 + L - 0.3, 2.6, 0.37);
    // the red neon in the room and two pendant lamps (seen through the panes)
    const neon = new THREE.MeshBasicMaterial({ color: P.red, transparent: true, opacity: 0.9 }); b.box(neon, 0.5, 0.9, 0.04, sx0 + 1.2, 1.5, -0.3);
    for (const x of [sx0 + 2.4, sx0 + 4.0]) { b.cyl(frame, 0.01, 0.01, 0.5, x, 2.5, -0.6, 3); b.cyl(gold, 0.18, 0.05, 0.2, x, 2.3, -0.6, 8); }
    // Horse and Dolphin Yard: the red fascia and the red Chinese lattice over the gate
    const yf = signMat(512, 128, '#c4161c', [['HORSE & DOLPHIN YARD', 0.5, 'bold 34px Georgia, serif', '#e0b860']], 0.7);
    panel(b, yf, yard - 0.1, 0.8, x0 + yard / 2, 3.4, 0.3); b.box(red, 0.35, 4.4, 0.3, x0 + 0.18, 0, 0.15);
    const lat = signMat(256, 256, '#c4161c', [], 0.2, (c, w, h) => { c.clearRect(0, 0, w, h); c.strokeStyle = '#c4161c'; c.lineWidth = 9; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const x = i * 64, y = j * 64; c.strokeRect(x + 8, y + 8, 48, 48); c.strokeRect(x + 22, y + 22, 20, 20); } });
    lat.transparent = true; lat.alphaTest = 0.5; lat.side = THREE.DoubleSide; panel(b, lat, yard - 0.5, 1.5, x0 + yard / 2 + 0.1, 1.7, 0.2);
    b.box(M.dark, yard - 0.5, 3.3, 0.05, x0 + yard / 2 + 0.1, 0, 0.0);
    // the pavement: red bollards with gold balls and the dragon railing (red rails, a green panel)
    for (const x of [x0 + 0.6, x0 + yard + 1.0]) { b.cyl(red, 0.11, 0.13, 0.9, x, 0, 2.6, 10); const s = new THREE.SphereGeometry(0.13, 10, 8); s.translate(x, 1.0, 2.6); b.add(gold, s); }
    const rx = sx0 + 1.4; b.cyl(red, 0.16, 0.18, 2.4, rx, 0, 1.5, 10); { const s = new THREE.SphereGeometry(0.2, 10, 8); s.translate(rx, 2.55, 1.5); b.add(gold, s); }
    const drag = signMat(512, 128, '#2f5a44', [], 0.05, (c, w, h) => { c.strokeStyle = '#8fbf9a'; c.lineWidth = 4; c.beginPath(); for (let x = 0; x < w; x += 4) c.lineTo(x, h / 2 + Math.sin(x / 30) * 30 * (1 - x / w)); c.stroke(); });
    { const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(sw - 1.2, 0.6), new THREE.Vector2(sw - 1.2, 1.1), new THREE.Vector2(0, 1.1)]); const sg2 = new THREE.ShapeGeometry(sh);
      const uv = sg2.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / (sw - 1.2), uv.getY(i) / 1.1); sg2.translate(rx, 0.4, 1.5); const m2 = drag.clone(); m2.side = THREE.DoubleSide; b.add(m2, sg2); }
    b.box(red, sw - 1.2, 0.08, 0.1, rx + (sw - 1.2) / 2, 1.5, 1.5);
    b.done(g);
  }
  if (K13 && K13.pts) {
    const b0 = new Build(); extr(b0, boxMat({ map: tex('tate_brick'), tile: [3, 3], color: mix(P.text, P.peach, 0.1), rough: 0.85 }), flat(K13.pts), 0, H - 0.5); b0.done(WEST);
    const [g, L] = frontOf(K13.pts), b = new Build(), grey = new THREE.MeshStandardMaterial({ color: mix(P.s0, P.crust, 0.4), roughness: 0.5 });
    for (let f = 0; f < 3; f++) for (const x of [-L * 0.22, L * 0.22]) sash(b, x, 5.2 + f * 2.9);
    b.box(grey, L, 4.3, 0.25, 0, 0, 0.12); b.box(warmIn(0.8), L - 1.4, 2.6, 0.05, -0.3, 0.6, 0.27);
    const sg = signMat(512, 128, '#2b2d33', [['金門', 0.5, 'bold 80px serif', '#d8b45a']], 0.7); panel(b, sg, L - 0.6, 0.9, 0, 3.3, 0.27);
    b.done(g);
  }
}
// the two restaurants by Piccadilly Circus (built above); the HUD outlines them
for (const [id, name] of [['fallow', 'Fallow'], ['kawan', 'Kawan']]) {
  const V = LM[name];
  if (V) { SIGHTS[id] = { at: V.at || [V.x, V.z], y: (V.h || 20) / 2, pts: V.pts, h: V.h || 20 }; PLACES[id] = new THREE.Vector3(V.x, V.h || 20, V.z); }
}

// ---------------------------------------------------------------------------------------------- mapped outlines, built by hand
// O: a flat list x0, z0, x1, z1, ... in the Westminster frame. extr: the outline as a solid from y0 to y1; edgesOf: each
// edge with its length and outward normal (whichever way the ring runs); crenel: battlements along the outline at y;
// windowsOn: pointed windows along every edge longer than `min`, every `step` metres
function extr(b, mat, O, y0, y1) { const sh = new THREE.Shape(); for (let i = 0; i < O.length; i += 2) i ? sh.lineTo(O[i], -O[i + 1]) : sh.moveTo(O[i], -O[i + 1]);
  const e = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false }); e.rotateX(-Math.PI / 2); e.translate(0, y0, 0); return b.add(mat, e); }
function edgesOf(O) { let A = 0; const n = O.length / 2, out = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += O[2 * i] * O[2 * j + 1] - O[2 * j] * O[2 * i + 1]; }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, ax = O[2 * i], az = O[2 * i + 1], bx = O[2 * j], bz = O[2 * j + 1], L = Math.hypot(bx - ax, bz - az);
    if (L > 0.05) out.push({ ax, az, bx, bz, L, nx: Math.sign(A) * (bz - az) / L, nz: -Math.sign(A) * (bx - ax) / L }); }
  return out; }
function crenel(b, mat, O, y, h = 0.8) { for (const e of edgesOf(O)) for (let t = 0.4; t < e.L - 0.3; t += 1.0) {
  const x = e.ax + (e.bx - e.ax) * t / e.L - e.nx * 0.2, z = e.az + (e.bz - e.az) * t / e.L - e.nz * 0.2; b.box(mat, 0.5, h, 0.5, x, y, z, Math.atan2(e.nx, e.nz)); } }
function windowsOn(b, O, y, w, h, step, mats, min = 6, skip = null) { let k = 0; for (const e of edgesOf(O)) { if (e.L < min) continue;
  const n = Math.max(1, Math.floor((e.L - 1) / step)), d = e.L / n;
  for (let i = 0; i < n; i++) { const t = (i + 0.5) * d, x = e.ax + (e.bx - e.ax) * t / e.L + e.nx * 0.06, z = e.az + (e.bz - e.az) * t / e.L + e.nz * 0.06;
    if (skip && skip(x, z)) continue; win(b, w, h, x, y, z, Math.atan2(e.nx, e.nz), mats[(k++ * 7 + (i * 3)) % mats.length]); } } }

// ---------------------------------------------------------------------------------------------- the Great Cloister
// Westminster Abbey's cloister (13th–14th c., Grade I) south of the nave: four vaulted walks round the garth, their
// arcades of traceried openings between buttresses, lean-to lead roofs behind a battlemented parapet; to the west the
// medieval range of the Deanery and the Jerusalem Chamber. The map had both as plain blocks with office windows.
{
  const b = new Build(), st = M.ashlar, open_ = M.dark;
  const lawn = boxMat({ color: mix(P.green, P.teal, 0.2).lerp(P.s0, 0.45), rough: 0.95, bump: 0 });
  b.box(lawn, 33.8, 0.1, 25.8, -200.3, 0, 202.9);                                   // the garth
  // a walk along the garth's edge from (x0, z0) to (x1, z1); w: its width, out of the garth (the walk's +z)
  const walk = (x0, z0, x1, z1, w) => {
    const L = Math.hypot(x1 - x0, z1 - z0), g = new THREE.Group(); g.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    g.rotation.y = -Math.atan2(z1 - z0, x1 - x0); WEST.add(g); const k = new Build();
    k.box(st, L + w * 2, 7.2, 0.8, 0, 0, w - 0.4);                                   // the outer wall
    k.box(st, L, 5.6, 0.7, 0, 0, 0.35); k.box(st, L, 0.25, 0.85, 0, 5.6, 0.35);         // the arcade wall and its string course
    for (let x = -L / 2; x <= L / 2 + 0.01; x += 0.9) k.box(st, 0.45, x % 1.8 < 0.9 ? 0.9 : 0.55, 0.55, x, 5.85, 0.3);   // the battlements
    const n = Math.max(1, Math.round(L / 4.3)), bw = L / n;
    for (let i = 0; i <= n; i++) k.box(st, 0.9, 5.0, 1.4, -L / 2 + i * bw, 0, -0.55);   // the buttresses
    for (let i = 0; i < n; i++) { const x = -L / 2 + (i + 0.5) * bw;
      win(k, bw - 1.6, 4.0, x, 0.9, -0.02, Math.PI, open_);                              // the traceried opening
      const c = new THREE.CircleGeometry((bw - 1.6) * 0.22, 12); c.rotateY(Math.PI); c.translate(x, 0.9 + 4.0 - (bw - 1.6) * 0.55, -0.04); k.add(st, c);
      for (const d of [-1, 1]) k.box(st, 0.14, 3.0, 0.2, x + d * (bw - 1.6) * 0.17, 0.9, -0.05); }
    k.add(leadM, quad([-L / 2 - w, 6.0, 0.7], [L / 2 + w, 6.0, 0.7], [L / 2 + w, 7.6, w - 0.8], [-L / 2 - w, 7.6, w - 0.8]));   // the lean-to roof
    k.add(leadM, quad([-L / 2 - w, 6.0, 0.7], [-L / 2 - w, 7.6, w - 0.8], [L / 2 + w, 7.6, w - 0.8], [L / 2 + w, 6.0, 0.7]));
    k.done(g);
  };
  walk(-183.4, 190.0, -217.2, 190.0, 8.2);   // north walk, along the nave's south aisle
  walk(-217.2, 190.0, -217.2, 215.8, 7.2);   // west
  walk(-217.2, 215.8, -183.4, 215.8, 6.6);   // south
  walk(-183.4, 215.8, -183.4, 190.0, 5.9);   // east
  // the Deanery and the Jerusalem Chamber: the mapped outline, 11 m of stone, battlements, pointed windows (lit at night)
  { const O = [-238.7, 216.3, -238.9, 209.5, -241.4, 209.6, -242.0, 189.6, -242.2, 184.2, -240.6, 184.1, -240.7, 181.6, -230.9, 181.6, -230.8, 184.5, -229.9, 184.4, -228.9, 212.2, -224.6, 212.0, -224.6, 216.1];
    extr(b, st, O, 0, 11); extr(b, leadM, O, 11, 11.4); crenel(b, st, O, 11);
    const wl = lit(mix(P.yellow, P.peach, 0.35), 0.45);
    for (const y of [2.0, 6.5]) windowsOn(b, O, y, 1.4, 3.0, 4.2, [wl, M.window, M.window]); }
  b.done(WEST);
}

// ---------------------------------------------------------------------------------------------- St Margaret's, Westminster
// The parish church of the Commons beside the Abbey: rebuilt 1486–1523 in Perpendicular Gothic, the north-west tower
// recased by John James (1734–38) with four corner turrets and a small lantern. Built on its mapped parts: the aisles
// (11 m), the clerestoried nave (16 m), the tower (32 m, turrets to 36, lantern to 38), the porches.
{
  const b = new Build(), st = M.ashlar, wl = lit(mix(P.yellow, P.peach, 0.3), 0.55);
  const AIS = [-155.4, 121.0, -126.5, 117.0, -116.5, 115.7, -114.3, 115.4, -114.8, 111.5, -115.1, 108.9, -116.3, 100.7, -117.1, 94.4, -151.7, 99.1, -158.1, 100.0, -157.3, 106.3, -156.2, 114.6];
  const NAV = [-157.3, 106.3, -116.3, 100.7, -113.5, 100.3, -112.4, 108.5, -115.1, 108.9, -156.2, 114.6];
  const TWR = [-158.1, 100.5, -152.0, 99.7, -152.9, 92.6, -160.6, 92.4, -161.2, 92.7, -160.2, 99.8];
  const POR = [[-126.5, 117.0, -116.5, 115.7, -116.0, 119.7, -117.8, 120.0, -117.6, 121.4, -125.8, 122.5], [-161.2, 106.9, -157.3, 106.3, -156.2, 114.6, -160.1, 115.1]];
  extr(b, st, AIS, 0, 9.6); crenel(b, st, AIS, 9.6, 0.7); extr(b, leadM, AIS, 9.4, 9.7);
  windowsOn(b, AIS, 2.4, 2.6, 5.6, 4.6, [M.window, wl, M.window], 3.5);                  // the aisle windows
  extr(b, st, NAV, 9.6, 14.2); crenel(b, st, NAV, 14.2, 0.7);
  windowsOn(b, NAV, 10.3, 2.2, 3.2, 4.6, [M.window, wl], 6);                              // the clerestory
  { // the low-pitched lead roof of the nave, its ridge along the axis
    const ax = (-112.4 - 157.3) / 2, a0 = [-157.0, 110.4], a1 = [-113.0, 104.4], dx = a1[0] - a0[0], dz = a1[1] - a0[1], L = Math.hypot(dx, dz);
    const g = new THREE.Group(); g.position.set((a0[0] + a1[0]) / 2, 14.2, (a0[1] + a1[1]) / 2); g.rotation.y = -Math.atan2(dz, dx); WEST.add(g);
    const r = new Build(); ridgeX(r, leadM, -L / 2, L / 2, 8.2, 0, 1.6); r.done(g); }
  { // the great east window
    const e = edgesOf(NAV).find((q) => q.nx > 0.9); if (e) { const x = (e.ax + e.bx) / 2 + e.nx * 0.08, z = (e.az + e.bz) / 2 + e.nz * 0.08; win(b, 5.0, 8.5, x, 3.5, z, Math.atan2(e.nx, e.nz), wl); } }
  for (const O of POR) { extr(b, st, O, 0, 5.2); crenel(b, st, O, 5.2, 0.6); }
  // the tower: four stages with string courses, the belfry openings, the clock, the corner turrets, the lantern
  extr(b, st, TWR, 0, 32); { const cx = -156.6, cz = 96.3; for (const y of [9.6, 17, 24.5]) extr(b, st, TWR.map((v, i) => (i % 2 ? cz : cx) + (v - (i % 2 ? cz : cx)) * 1.05), y, y + 0.45); }
  crenel(b, st, TWR, 32, 1.0);
  windowsOn(b, TWR, 25.5, 1.8, 4.6, 3.6, [M.dark], 5);                                    // the belfry
  windowsOn(b, TWR, 18.0, 1.2, 3.0, 4.0, [M.window], 5);
  { const e = edgesOf(TWR).find((q) => q.nz < -0.9); if (e) { const x = (e.ax + e.bx) / 2 + e.nx * 0.12, z = (e.az + e.bz) / 2 + e.nz * 0.12;   // the clock on the north face
      const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c2 = cv.getContext('2d'); c2.fillStyle = '#' + mix(P.text, P.o2, 0.3).getHexString(); c2.beginPath(); c2.arc(64, 64, 63, 0, 7); c2.fill();
      c2.fillStyle = c2.strokeStyle = '#' + P.crust.getHexString(); c2.lineWidth = 3; for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; c2.beginPath(); c2.moveTo(64 + Math.sin(a) * 46, 64 - Math.cos(a) * 46); c2.lineTo(64 + Math.sin(a) * 58, 64 - Math.cos(a) * 58); c2.stroke(); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const dm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: new THREE.Color(1, 0.9, 0.75), emissiveMap: t, emissiveIntensity: 0 }); dm.userData.k = 0.35; live.windowMats.push(dm);
      const d = new THREE.CircleGeometry(1.3, 24); d.rotateY(Math.atan2(e.nx, e.nz)); d.translate(x, 13.6, z); b.add(dm, d);
      const ring = new THREE.TorusGeometry(1.35, 0.12, 6, 24); ring.rotateY(Math.atan2(e.nx, e.nz)); ring.translate(x, 13.6, z); b.add(M.gold, ring); } }
  for (const [x, z] of [[-160.9, 93.0], [-153.3, 92.0], [-152.4, 99.4], [-159.8, 100.4]]) {
    const t = new THREE.CylinderGeometry(0.75, 0.75, 4.0, 8); t.translate(x, 32 + 2.0, z); b.add(st, t);
    const c = new THREE.ConeGeometry(0.85, 2.4, 8); c.translate(x, 36 + 1.2, z); b.add(st, c); b.box(M.gold, 0.08, 0.9, 0.08, x, 38.4, z); }
  { const t = new THREE.CylinderGeometry(1.1, 1.3, 3.2, 8); t.translate(-156.6, 33.6, 96.3); b.add(st, t);
    b.add(leadM, new THREE.SphereGeometry(1.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), -156.6, 35.2, 96.3); b.box(M.gold, 0.1, 1.4, 0.1, -156.6, 36.3, 96.3); }
  b.done(WEST);
}

// ---------------------------------------------------------------------------------------------- Trafalgar Square
// Laid out by Charles Barry (1840–45) in the square's own frame: x along it (east), z out of it toward Whitehall (the
// square's north, toward the National Gallery, is -z). Nelson's Column (Railton 1840–43, 51.6 m): the stepped base
// with Landseer's four bronze lions on its diagonals, the pedestal with the four bronze reliefs, the fluted granite
// shaft, the bronze capital, Baily's Nelson looking down Whitehall. Lutyens's two fountains (1939) with their lobed
// granite basins, the vases and the mermaid and triton groups; the north terrace with its balustrade and the central
// staircase (2003); the plinths with Napier, Havelock, George IV and, on the fourth plinth, "Lady in Blue" (Tschabalala
// Self, 2026); the Bude lamps. Behind it the National Gallery (Wilkins, 1832–38) with its portico, dome and cupolas,
// and to the east St Martin-in-the-Fields (Gibbs, 1722–26) with its steeple and clock. In December the Norway spruce
// from Oslo stands in front of the staircase (lit from the first Thursday of December until early January).
// the research coordinates are true east/south of the tower (the map's raw frame): TQ undoes WEST's 7° turn
const TQ = new THREE.Group(); TQ.rotation.y = META.theta * rad; WEST.add(TQ);
const archS = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.closePath(); return s; };
const tq2w = (x, z) => { const c = Math.cos(META.theta * rad), s = Math.sin(META.theta * rad); return [x * c + z * s, -x * s + z * c]; };
{
  const C = [-232.5, -780.0], G = new THREE.Group(); G.position.set(C[0], 0, C[1]); G.rotation.y = Math.atan2(0.2581, 0.9661); TQ.add(G);
  const b = new Build(), st = portland, gran = boxMat({ map: tex('ashlar'), tile: [7, 7], color: mix(P.s2, P.rose, 0.25).lerp(P.o1, 0.3), bump: 0.015 }), granS = boxMat({ color: mix(P.s2, P.rose, 0.22).lerp(P.o1, 0.3), rough: 0.55, bump: 0 });
  const bron = M.bronze, dark = boxMat({ color: mix(P.s0, P.crust, 0.35).lerp(P.green, 0.05), metal: 0.85, rough: 0.35, bump: 0 });
  const glassW = boxMat({ color: mix(P.s0, P.blue, 0.2), rough: 0.25, metal: 0.3, bump: 0 }), winM = lit(mix(P.yellow, P.peach, 0.35), 0.6);
  live.flood.push([portland, 0.32], [granS, 0.38], [dark, 0.12]);
  const fig = (bb, mat, x, y, z, h, arm = 0, ry = 0) => {   // a standing figure, h tall
    bb.cyl(mat, h * 0.1, h * 0.13, h * 0.47, x, y, z, 8); bb.cyl(mat, h * 0.12, h * 0.1, h * 0.3, x, y + h * 0.47, z, 8);
    const hd = new THREE.SphereGeometry(h * 0.07, 8, 6); hd.translate(x, y + h * 0.84, z); bb.add(mat, hd);
    const a = new THREE.CylinderGeometry(h * 0.025, h * 0.03, h * 0.36, 6); a.translate(0, -h * 0.18, 0); a.rotateZ(Math.PI - arm); a.rotateY(ry); a.translate(x + Math.cos(ry) * h * 0.12, y + h * 0.74, z - Math.sin(ry) * h * 0.12); bb.add(mat, a);
  };
  const balus = (x0, z0, x1, z1, y, h = 1.0) => { const L = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(-(z1 - z0), x1 - x0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    b.box(st, L, 0.2, 0.6, mx, y, mz, a); b.box(st, L, 0.18, 0.62, mx, y + h - 0.18, mz, a);
    for (let k = 0.2; k < L; k += 0.45) b.cyl(st, 0.09, 0.13, h - 0.38, x0 + (x1 - x0) * k / L, y + 0.2, z0 + (z1 - z0) * k / L, 6); };

  // ---- Nelson's Column
  {
    for (const [y, s] of [[0, 10.3], [0.85, 8.7], [1.7, 7.06]]) b.box(granS, s, 0.85, s, 0, y, 0);
    b.box(granS, 7.2, 0.6, 7.2, 0, 2.55, 0); b.box(granS, 6.6, 6.2, 6.6, 0, 3.15, 0); b.box(granS, 7.3, 0.9, 7.3, 0, 9.35, 0); b.box(granS, 5.0, 1.4, 5.0, 0, 10.25, 0);
    for (let i = 0; i < 4; i++) {   // the four bronze reliefs (Nile, Copenhagen, Trafalgar, St Vincent): figures on a deck under rigging
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 400; const c = cv.getContext('2d'), rng = makeRng(31 + i);
      const br = (k) => '#' + mix(P.s1, P.peach, 0.3).lerp(P.green, 0.12).multiplyScalar(k).getHexString();
      c.fillStyle = br(0.55); c.fillRect(0, 0, 512, 400); c.strokeStyle = br(0.9); c.lineWidth = 14; c.strokeRect(7, 7, 498, 386);
      c.strokeStyle = br(0.75); c.lineWidth = 3; for (let k = 0; k < 4; k++) { const x = 60 + k * 120 + rng() * 30; c.beginPath(); c.moveTo(x, 330); c.lineTo(x + 10, 30); c.stroke();
        for (let j = 0; j < 3; j++) { c.beginPath(); c.moveTo(x - 50, 80 + j * 60); c.lineTo(x + 60, 70 + j * 60); c.stroke(); } }
      c.fillStyle = br(0.42); c.fillRect(20, 330, 472, 50);
      for (let k = 0; k < 11; k++) { const x = 40 + k * 42 + rng() * 14, h = 120 + rng() * 40, y = 330 - h; c.fillStyle = br(0.95 + rng() * 0.25);
        c.beginPath(); c.ellipse(x, y + h * 0.55, 15, h * 0.38, (rng() - 0.5) * 0.3, 0, 7); c.fill(); c.beginPath(); c.arc(x + 2, y + 12, 11, 0, 7); c.fill();
        c.lineWidth = 7; c.strokeStyle = br(0.9); c.beginPath(); c.moveTo(x, y + h * 0.35); c.lineTo(x + (rng() - 0.5) * 70, y + h * 0.1 + rng() * 40); c.stroke(); }
      if (i === 2) { c.fillStyle = br(1.2); c.beginPath(); c.ellipse(256, 315, 70, 18, 0, 0, 7); c.fill(); }   // Nelson falling, held by his men
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const m = new THREE.MeshStandardMaterial({ map: t, metalness: 0.75, roughness: 0.4, bumpMap: t, bumpScale: 2 });
      const a = i * Math.PI / 2, r = new THREE.PlaneGeometry(4.2, 3.3); r.translate(0, 6.4, 3.32); r.rotateY(a); b.add(m, r);
      const fr = new THREE.BoxGeometry(4.6, 3.7, 0.1); fr.translate(0, 6.4, 3.27); fr.rotateY(a); b.add(bron, fr); }
    // the cross-shaped base: an arm on each diagonal, a lion lying on it, head outward
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const a = Math.atan2(sx, sz), ax = Math.sin(a), az = Math.cos(a);
      const arm = new THREE.BoxGeometry(2.9, 1.7, 7.0); arm.translate(0, 0.85, 9.6); arm.rotateY(a); b.add(granS, arm);
      const L = new THREE.Group(); L.position.set(ax * 10.6, 1.7, az * 10.6); L.rotation.y = a; G.add(L); const lb = new Build();
      const sp = (sx, sy, sz, x, y, z, rx = 0) => { const g = new THREE.SphereGeometry(1, 18, 12); g.scale(sx, sy, sz); if (rx) g.rotateX(rx); g.translate(x, y, z); lb.add(dark, g); };
      sp(0.85, 0.7, 2.0, 0, 0.85, -0.7);                       // the long low body
      sp(1.0, 0.85, 0.95, 0, 0.9, -2.2);                       // the haunches, hind legs folded under
      for (const s of [-1, 1]) { sp(0.35, 0.45, 0.9, s * 0.75, 0.45, -1.9); lb.box(dark, 0.42, 0.32, 1.4, s * 0.78, 0, -1.0); }
      sp(0.95, 1.0, 0.9, 0, 1.15, 0.75);                       // the chest
      sp(1.15, 1.25, 0.95, 0, 1.75, 1.15, -0.3);               // the mane
      sp(0.55, 0.62, 0.6, 0, 2.05, 1.85);                      // the head
      sp(0.33, 0.3, 0.42, 0, 1.82, 2.35);                      // the muzzle
      for (const s of [-1, 1]) { sp(0.12, 0.14, 0.08, s * 0.38, 2.6, 1.7); lb.box(dark, 0.4, 0.38, 2.1, s * 0.45, 0, 1.6); sp(0.25, 0.2, 0.3, s * 0.45, 0.18, 2.7); }   // ears, forelegs, paws
      const tail = new THREE.TorusGeometry(0.8, 0.09, 6, 16, Math.PI); tail.rotateX(Math.PI / 2); tail.translate(0.9, 0.12, -3.0); lb.add(dark, tail);
      lb.done(L);
    }
    // the shaft: fluted granite with a little entasis, the bronze capital, the drum and Nelson with his hat
    const prof = []; for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push(new THREE.Vector2(1.55 - 0.25 * t * t, 11.65 + 29.5 * t)); }
    const sh = new THREE.LatheGeometry(prof, 48), p = sh.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), k = 1 - 0.035 * Math.max(0, Math.cos(Math.atan2(z, x) * 24)); p.setX(i, x * k); p.setZ(i, z * k); }
    sh.computeVertexNormals(); b.add(granS, sh);
    b.cyl(granS, 1.9, 1.75, 0.5, 0, 11.65, 0, 24); b.cyl(granS, 1.42, 1.42, 0.3, 0, 41.15, 0, 24);
    // the bronze Corinthian capital (cast from the guns of HMS Royal George): bell, two rows of acanthus, corner volutes, abacus
    b.add(dark, new THREE.LatheGeometry([[1.3, 0], [1.45, 1.2], [1.75, 2.4], [2.05, 3.0], [2.0, 3.1]].map(([r, y]) => new THREE.Vector2(r, y)), 24), 0, 41.4, 0);
    for (let row = 0; row < 2; row++) for (let i = 0; i < 8; i++) {
      const a = (i + row * 0.5) * Math.PI / 4, h = row ? 1.7 : 1.15, r0 = row ? 1.45 : 1.35, lf = new THREE.SphereGeometry(1, 8, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);
      lf.scale(0.32, h, 0.16); lf.rotateX(0.45); lf.translate(0, 0, 0.0); lf.rotateY(Math.PI / 2 - a); lf.translate(Math.cos(a) * r0, 41.5 + row * 0.75, Math.sin(a) * r0); b.add(dark, lf); }
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2, v = new THREE.TorusGeometry(0.24, 0.08, 6, 12); v.rotateY(Math.PI / 2 - a); v.translate(Math.cos(a) * 2.15, 44.0, Math.sin(a) * 2.2); b.add(dark, v); }
    { const ab = new THREE.CylinderGeometry(3.2, 3.0, 0.55, 4, 1); ab.rotateY(Math.PI / 4); ab.translate(0, 44.75, 0); b.add(dark, ab); }
    // the round drum on the abacus with its little railing, and Baily's Nelson (5.2 m, Craigleith sandstone)
    b.cyl(granS, 1.55, 1.45, 1.1, 0, 45.0, 0, 24); b.cyl(granS, 1.6, 1.6, 0.25, 0, 46.1, 0, 24);
    { const nb = new Build(), N = new THREE.Group(); N.position.set(0, 46.35, 0); G.add(N);   // he faces +z: down Whitehall
      const stat = boxMat({ color: mix(P.text, P.o2, 0.45).lerp(P.yellow, 0.06), rough: 0.85, bump: 0.01 }); live.flood.push([stat, 0.6]);
      const sp = (sx, sy, sz, x, y, z, rx = 0, rz = 0) => { const g = new THREE.SphereGeometry(1, 14, 10); g.scale(sx, sy, sz); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); nb.add(stat, g); };
      nb.cyl(stat, 0.95, 0.95, 0.25, 0, 0, 0, 16);                                      // the plinth
      const rope = new THREE.TorusGeometry(0.42, 0.16, 8, 16); rope.rotateX(Math.PI / 2); rope.translate(-0.3, 0.42, -0.7); nb.add(stat, rope);   // the coil of rope behind
      for (const s of [-1, 1]) nb.cyl(stat, 0.17, 0.21, 2.1, s * 0.24, 0.25, s * 0.15, 10);   // the legs, one a little forward
      const coat = new THREE.CylinderGeometry(0.43, 0.62, 1.15, 14); coat.translate(0, 2.0, 0); nb.add(stat, coat);   // the coat's skirts
      nb.cyl(stat, 0.46, 0.55, 1.2, 0, 2.55, 0, 14);                                    // the body
      sp(0.62, 0.22, 0.4, 0, 3.75, 0);                                                    // the shoulders
      const cl = new THREE.CylinderGeometry(0.55, 0.95, 3.0, 14, 1, true, Math.PI * 0.62, Math.PI * 1.15); cl.translate(0, 2.25, -0.08); nb.add(stat, cl);   // the cloak behind
      // the left arm down to the sword hilt; the empty right sleeve pinned across the chest
      const la = new THREE.CylinderGeometry(0.11, 0.14, 1.4, 8); la.translate(0, -0.7, 0); la.rotateZ(0.18); la.translate(0.58, 3.75, 0.05); nb.add(stat, la);
      const rs = new THREE.CylinderGeometry(0.1, 0.13, 0.75, 8); rs.translate(0, -0.37, 0); rs.rotateX(-0.9); rs.rotateZ(-0.6); rs.translate(-0.55, 3.72, 0.05); nb.add(stat, rs);
      const sw = new THREE.CylinderGeometry(0.035, 0.05, 1.9, 6); sw.rotateX(0.25); sw.translate(0.68, 1.8, 0.2); nb.add(stat, sw);
      nb.cyl(stat, 0.11, 0.12, 0.25, 0, 3.85, 0, 8); sp(0.2, 0.25, 0.22, 0, 4.25, 0.02);   // neck, head
      // the bicorne, worn athwartships: a flat half-disc across the head
      { const hs = new THREE.Shape(); hs.moveTo(-0.58, 0); hs.quadraticCurveTo(-0.45, 0.36, 0, 0.36); hs.quadraticCurveTo(0.45, 0.36, 0.58, 0); hs.closePath(); const hat = new THREE.ExtrudeGeometry(hs, { depth: 0.16, bevelEnabled: false }); hat.translate(0, 4.36, -0.08); nb.add(stat, hat); }
      sp(0.22, 0.12, 0.2, 0, 4.42, 0);
      nb.done(N); }
  }
  // ---- the lower square: paving, the side walls rising to the terrace, the round lamp pedestals at their ends
  const pave = boxMat({ map: tex('ashlar'), tile: [3.0, 3.0], color: mix(P.text, P.rose, 0.35).lerp(P.o1, 0.35), bump: 0.01 });
  b.box(pave, 104, 0.12, 76, 0, -0.08, -23);
  for (const s of [-1, 1]) {
    const sw = new THREE.Shape(); sw.moveTo(-10.8, 0); sw.lineTo(-61.1, 0); sw.lineTo(-61.1, 3.9); sw.lineTo(-30, 3.9); sw.lineTo(-10.8, 1.2); sw.closePath();
    const w = new THREE.ExtrudeGeometry(sw, { depth: 1.2, bevelEnabled: false }); w.rotateY(Math.PI / 2); w.translate(s * 51.2 - 0.6, 0, 0); w.scale(1, 1, 1); b.add(st, w);
    b.cyl(gran, 1.9, 1.9, 3.4, s * 51.2, 0, 10.8, 20);
  }
  // ---- the north terrace: its wall with the imperial measures, the balustrade, the staircase, the corner steps, lifts
  {
    const TZ = -61.1, TH = 2.9;
    for (const [x0, x1] of [[-51.2, -13], [13, 51.2]]) { b.box(st, x1 - x0, TH, 1.0, (x0 + x1) / 2, 0, TZ - 0.5); balus(x0, TZ - 0.3, x1, TZ - 0.3, TH); }
    b.box(pave, 104, TH, 12, 0, 0, TZ - 7.0);                                   // the terrace itself
    // the central staircase (Foster, 2003), 26 m wide, set out in front of the wall: two flights of eight steps with a landing between,
    // stepped granite cheeks at its sides, bronze handrails down the middle and at the thirds
    { const R = TH / 16, T = 0.44;
      let z = TZ; for (let i = 15; i >= 0; i--) { const top = (i + 1) * R; if (i === 7) { b.box(pave, 26, top, 2.2, 0, 0, z + 1.1); z += 2.2; } else { b.box(pave, 26, top, T, 0, 0, z + T / 2); z += T; } }
      const front = z;
      for (const s of [-1, 1]) { const ch = new THREE.Shape(); ch.moveTo(TZ, 0); ch.lineTo(front, 0); ch.lineTo(front, 0.5); ch.lineTo(TZ + 0.3, TH + 0.5); ch.lineTo(TZ, TH + 0.5); ch.closePath();
        const g = new THREE.ExtrudeGeometry(ch, { depth: 0.8, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(s * 13.4 + 0.4, 0, 0); b.add(gran, g);
        b.box(gran, 1.1, 1.0, 1.1, s * 13.4, 0, front - 0.55); }
      for (const x of [-8.7, 0, 8.7]) { const a = V3(x, 1.0, front - 0.2), c = V3(x, TH + 1.0, TZ - 0.3); strut(b, bron, a, c, 0.05, 0.05, 6);
        for (let k = 0; k <= 4; k++) { const t = k / 4, p = a.clone().lerp(c, t); strut(b, bron, V3(p.x, p.y - 1.0, p.z), p, 0.03, 0.03, 4); } } }
    for (let i = 0; i < 7; i++) b.box(bron, 0.9, 0.06, 0.08, -34 + i * 2.0, 1.4, TZ + 0.02);   // the bronze standards of length
    for (const s of [-1, 1]) { b.box(boxMat({ color: mix(P.text, P.sky, 0.3), rough: 0.1, metal: 0.4, bump: 0 }), 3.3, 2.6, 2.0, s * 26.6, TH, TZ - 5.0); }   // the glass lift heads
    for (const x of [-6, 0, 6]) { b.box(st, 0.8, 1.2, 0.6, x + 14, 1.0, TZ - 0.4); const bu = new THREE.SphereGeometry(0.32, 8, 6); bu.translate(x + 14, 2.55, TZ - 0.3); b.add(bron, bu); }   // the admirals' busts
  }
  // ---- the fountains: lobed granite basins, their vases, bronze groups, the jets (lit by LEDs at night)
  {
    const water = boxMat({ color: mix(P.blue, P.teal, 0.35).lerp(P.s0, 0.45), rough: 0.08, metal: 0.5, bump: 0 });
    const jetM = new THREE.MeshStandardMaterial({ color: mix(P.text, P.sky, 0.2), transparent: true, opacity: 0.55, roughness: 0.2, emissive: mix(P.sky, P.text, 0.4), emissiveIntensity: 0, depthWrite: false });
    jetM.userData.k = 0.55; live.windowMats.push(jetM);
    for (const s of [-1, 1]) {
      const cx = s * 25.2, cz = -33.8, lobe = (r) => { const sh = new THREE.Shape(); const n = 96;
        for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t), sq = 1 / Math.max(Math.abs(c), Math.abs(sn)) ** 0.85, rr = r * (0.78 * sq + 0.22 * (1 + 0.32 * Math.cos(4 * t)));
          const x = cx + c * rr, z = cz + sn * rr; i ? sh.lineTo(x, z) : sh.moveTo(x, z); } return sh; };
      const outer = lobe(14.0), inner = lobe(13.3); outer.holes.push(new THREE.Path(inner.getPoints(96)));
      const wl = new THREE.ExtrudeGeometry(outer, { depth: 0.95, bevelEnabled: false }); wl.rotateX(Math.PI / 2); wl.translate(0, 0.95, 0); b.add(gran, wl);
      const wt = new THREE.ShapeGeometry(inner, 4); wt.rotateX(Math.PI / 2); wt.translate(0, 0.6, 0); b.add(water, wt);
      // the central bowl on its stem, with the vase and the main jet
      b.cyl(gran, 3.2, 3.2, 0.7, cx, 0.6, cz, 32); b.cyl(gran, 0.8, 0.6, 1.6, cx, 1.3, cz, 16);
      b.add(gran, new THREE.LatheGeometry([[0.4, 0], [2.6, 0.5], [3.1, 1.1], [3.0, 1.2], [0.6, 1.0]].map(([r, y]) => new THREE.Vector2(r, y)), 32), cx, 2.9, cz);
      b.add(st, new THREE.LatheGeometry([[0.5, 0], [0.9, 0.6], [0.6, 1.4], [1.0, 2.1], [0.4, 2.5]].map(([r, y]) => new THREE.Vector2(r, y)), 16), cx, 4.0, cz);
      const j = new THREE.CylinderGeometry(0.12, 0.5, 6.5, 10, 1, true); j.translate(cx, 6.5 + 3.25, cz); b.add(jetM, j);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, jj = new THREE.CylinderGeometry(0.04, 0.12, 3.2, 6, 1, true); jj.rotateZ(0.35); jj.rotateY(a); jj.translate(cx + Math.cos(a) * 0.7, 4.9 + 1.4, cz - Math.sin(a) * 0.7); b.add(jetM, jj); }
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, r = 7.5, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, jj = new THREE.CylinderGeometry(0.05, 0.18, 2.6, 6, 1, true); jj.translate(x, 0.6 + 1.3, z); b.add(jetM, jj); }
      // the bronze groups in the east and west lobes: a mermaid or a triton with dolphins on a rock
      for (const [gx, mer] of [[cx - s * 10.7, false], [cx + s * 10.7, true]]) {
        b.cyl(gran, 1.6, 1.9, 1.2, gx, 0.4, cz, 12);
        const tl = new THREE.TorusGeometry(0.9, 0.32, 8, 16, Math.PI * 1.3); tl.rotateY(Math.PI / 2); tl.translate(gx, 2.1, cz); b.add(dark, tl);   // the fish tail
        fig(b, dark, gx, 1.8, cz, 2.6, mer ? 2.4 : 1.2);
        for (const d of [-1, 1]) { const dol = new THREE.SphereGeometry(1, 10, 8); dol.scale(0.35, 0.35, 1.2); dol.rotateX(d * 0.5); dol.translate(gx + d * 1.1, 1.9, cz + d * 0.8); b.add(dark, dol); }
      }
    }
  }
  // ---- the plinths: Napier and Havelock to the south, George IV on horseback and the fourth plinth to the north
  for (const [x, z] of [[-40.1, -10.8], [40.3, -10.6]]) { b.box(gran, 2.8, 2.0, 2.8, x, 0, z); b.box(gran, 2.2, 4.0, 2.2, x, 2.0, z); b.box(gran, 2.6, 0.4, 2.6, x, 5.8, z); fig(b, bron, x, 6.2, z, 3.0, 0.4); }
  { const x = 41.4, z = -58.8; b.box(gran, 4.6, 1.0, 6.4, x, 0, z); b.box(gran, 3.6, 5.6, 5.4, x, 1.0, z); b.box(gran, 4.2, 0.5, 6.0, x, 6.6, z);
    const horse = new THREE.SphereGeometry(1, 12, 8); horse.scale(0.7, 0.75, 1.6); horse.translate(x, 8.9, z); b.add(bron, horse);
    for (const [dx, dz] of [[-0.4, -1.1], [0.4, -1.1], [-0.4, 1.1], [0.4, 1.1]]) b.cyl(bron, 0.14, 0.12, 1.9, x + dx, 7.1, z + dz, 6);
    strut(b, bron, V3(x, 9.2, z + 1.2), V3(x, 10.4, z + 1.9), 0.35, 0.25, 8); const hh = new THREE.SphereGeometry(1, 10, 8); hh.scale(0.3, 0.35, 0.65); hh.translate(x, 10.5, z + 2.3); b.add(bron, hh);
    fig(b, bron, x, 9.3, z - 0.1, 2.3, 0.9); }
  { const x = -39.9, z = -59.5; b.box(gran, 3.4, 1.0, 5.3, x, 0, z); b.box(gran, 2.8, 5.6, 4.7, x, 1.0, z); b.box(gran, 3.2, 0.5, 5.1, x, 6.6, z);
    // "Lady in Blue": a woman in a dress, mid-step, in bronze with a lapis-blue patina
    const lapis = boxMat({ color: mix(P.blue, P.sapph, 0.4).lerp(P.s0, 0.25), metal: 0.6, rough: 0.35, bump: 0, pat: 'bronze', col2: mix(P.sapph, P.teal, 0.5) });
    const dr = new THREE.CylinderGeometry(0.35, 1.1, 2.6, 14); dr.translate(x, 7.1 + 1.3, z); b.add(lapis, dr);
    b.cyl(lapis, 0.42, 0.3, 1.3, x, 9.7, z, 12); const hd = new THREE.SphereGeometry(0.3, 10, 8); hd.translate(x, 11.35, z); b.add(lapis, hd);
    const hair = new THREE.SphereGeometry(0.42, 10, 8); hair.scale(1, 0.8, 1); hair.translate(x, 11.55, z - 0.05); b.add(lapis, hair);
    for (const s of [-1, 1]) strut(b, lapis, V3(x + s * 0.38, 10.8, z), V3(x + s * 0.65, 9.7, z + 0.2 * s), 0.1, 0.08, 6);
    b.cyl(lapis, 0.16, 0.12, 0.9, x + 0.25, 7.1, z + 0.55, 8); const ring = new THREE.TorusGeometry(0.28, 0.06, 6, 16); ring.translate(x, 10.75, z + 0.25); b.add(M.gold, ring); }
  // ---- the Bude lamps: two tall bronze columns by the north steps, two on the round pedestals to the south
  {
    const lampM = new THREE.MeshStandardMaterial({ color: P.text, emissive: mix(P.yellow, P.peach, 0.3), emissiveIntensity: 0, roughness: 0.3 }); live.lampMats.push(lampM);
    const lamp = (x, y, z, h) => { b.cyl(bron, 0.32, 0.2, h, x, y, z, 10); b.cyl(bron, 0.5, 0.5, 0.3, x, y + h, z, 8);
      const l = new THREE.CylinderGeometry(0.5, 0.36, 1.2, 8); l.translate(x, y + h + 0.9, z); b.add(lampM, l); const c = new THREE.ConeGeometry(0.6, 0.6, 8); c.translate(x, y + h + 1.8, z); b.add(bron, c); };
    for (const s of [-1, 1]) { lamp(s * 39.4, 0, -70.6, 6.0); lamp(s * 51.2, 3.4, 10.8, 1.8); }
    for (let x = -48; x <= 48; x += 12) if (Math.abs(x) > 15) lamp(x, 2.9 + 1.0, -61.4, 2.4);
  }
  // ---- the Christmas tree (Oslo's gift): stands from the first Thursday of December to 6 January, lit at night
  {
    const T = new THREE.Group(); T.position.set(0, 0, -45.5); G.add(T); const tb = new Build();
    const fir = boxMat({ color: mix(P.green, P.teal, 0.2).lerp(P.s0, 0.55), rough: 0.9, bump: 0 });
    for (let i = 0; i < 9; i++) { const y = 1.5 + i * 2.1, r = 5.2 * (1 - i / 9.5); const c = new THREE.ConeGeometry(r, 3.6, 12); c.translate(0, y + 1.8, 0); tb.add(fir, c); }
    tb.cyl(M.wood || bron, 0.35, 0.3, 2.0, 0, 0, 0, 8);
    const bulb = new THREE.MeshStandardMaterial({ color: P.text, emissive: mix(P.text, P.yellow, 0.25), emissiveIntensity: 0, roughness: 0.3 }); live.lampMats.push(bulb);
    for (let s = 0; s < 18; s++) { const a = s / 18 * Math.PI * 2; for (let k = 0; k < 14; k++) { const t = k / 14, y = 2.0 + t * 18.5, r = 5.0 * (1 - t) + 0.25;   // the Norwegian vertical strings
      const g = new THREE.SphereGeometry(0.1, 5, 4); g.translate(Math.cos(a) * r, y, Math.sin(a) * r); tb.add(bulb, g); } }
    const star = new THREE.OctahedronGeometry(0.5); star.translate(0, 21.4, 0); tb.add(bulb, star);
    tb.done(T, false); live.xmasTree = T; T.visible = false;
  }
  b.done(G);
  { const w = tq2w(C[0], C[1]); SIGHTS.trafalgar = { at: w, y: 25 }; PLACES.trafalgar = new THREE.Vector3(w[0], 30, w[1]); }
}
// the National Gallery: the long front of Portland stone with its octastyle portico, the dome and the two cupolas
{
  const G = new THREE.Group(); G.position.set(-232.5, 0, -780.0); G.rotation.y = Math.atan2(0.2581, 0.9661); TQ.add(G);   // the square's frame
  const b = new Build(), st = portland, glassW = boxMat({ color: mix(P.s0, P.blue, 0.2), rough: 0.25, metal: 0.3, bump: 0 }), winM = lit(mix(P.yellow, P.peach, 0.35), 0.5);
  const F = -103.2;                                                           // the front wall (the square's north is -z)
  b.box(st, 112, 1.8, 22, 0, 0, F - 11); b.box(st, 112, 16.2, 22, 0, 1.8, F - 11);
  b.box(st, 113, 1.0, 23, 0, 15.6, F - 11); b.box(st, 112, 0.9, 22.4, 0, 16.6, F - 11);
  for (let x = -55; x <= 55; x += 0.45) if (Math.abs(x) > 11 || true) b.cyl(st, 0.09, 0.12, 0.7, x, 17.5, F + 0.3, 6);
  b.box(st, 112, 0.18, 0.6, 0, 18.2, F + 0.3);
  for (const s of [-1, 1]) { b.box(st, 15, 17, 22, s * 63.5, 0, F - 4.8 - 11); b.box(st, 15.6, 1.3, 22.6, s * 63.5, 16, F - 15.8);
    for (const dx of [-6.2, -5.2, 5.2, 6.2]) b.box(st, 0.7, 14, 0.5, s * 63.5 + dx, 1.8, F - 4.8 + 0.25);
    b.cyl(st, 1.85, 1.85, 3.2, s * 51.7, 17.4, F - 4.2, 8); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, w = new THREE.ShapeGeometry(archS(0.8, 1.8), 6); w.rotateY(a); w.translate(s * 51.7 + Math.sin(a) * 1.86, 17.9, F - 4.2 + Math.cos(a) * 1.86); b.add(M.window, w); }
    b.add(leadM, new THREE.LatheGeometry([[2.1, 0], [1.7, 0.8], [0.9, 1.6], [0.3, 2.0], [0.05, 2.6]].map(([r, y]) => new THREE.Vector2(r, y)), 8), s * 51.7, 20.6, F - 4.2);
    // the side porticoes: four Corinthian columns and a pediment
    for (let i = 0; i < 4; i++) { const x = s * (27.5 + i * 3.0); b.cyl(st, 0.5, 0.42, 11.6, x, 1.8, F + 2.0, 14); b.box(st, 1.2, 0.8, 1.2, x, 13.0, F + 2.0); }
    b.box(st, 11.0, 1.8, 3.0, s * 32, 13.8, F + 1.6); }
  // windows: tall sashes with cornices below, blind windows above
  for (let x = -54; x <= 54; x += 3.6) { if (Math.abs(x) < 11.5 || (Math.abs(x) > 25 && Math.abs(x) < 39)) continue;
    const g = new THREE.ShapeGeometry(new THREE.Shape([[-0.8, 0], [0.8, 0], [0.8, 3.6], [-0.8, 3.6]].map(([a, c]) => new THREE.Vector2(a, c)))); g.translate(x, 3.4, F + 0.06); b.add(x % 2 ? winM : glassW, g);
    b.box(st, 2.2, 0.35, 0.5, x, 7.2, F + 0.2); b.box(st, 1.7, 3.2, 0.12, x, 10.2, F + 0.08); }
  // the portico: eight Corinthian columns on the podium, the entablature, the low pediment
  b.box(st, 24, 3.0, 9.0, 0, 0, F + 3.5); for (let i = 0; i < 8; i++) b.box(st, 30 - i * 0.0, 0.25, 0.5, 0, 0, F + 8.3 + i * 0.5 - 4);
  for (let i = 0; i < 8; i++) { const x = -9.45 + i * 2.7; b.cyl(st, 0.52, 0.44, 9.4, x, 3.0, F + 8.5, 16); b.box(st, 1.3, 0.6, 1.3, x, 3.0, F + 8.5);
    b.add(st, new THREE.LatheGeometry([[0.44, 0], [0.7, 0.6], [0.85, 0.9]].map(([r, y]) => new THREE.Vector2(r, y)), 12), x, 12.4, F + 8.5); }
  for (const x of [-9.45, 9.45]) b.cyl(st, 0.52, 0.44, 9.4, x, 3.0, F + 5.3, 16);
  b.box(st, 21.6, 2.2, 6.6, 0, 13.3, F + 6.2);
  { const tri = new THREE.Shape(); tri.moveTo(-11.0, 0); tri.lineTo(11.0, 0); tri.lineTo(0, 2.6); tri.closePath(); const pd = new THREE.ExtrudeGeometry(tri, { depth: 6.6, bevelEnabled: false }); pd.translate(0, 15.5, F + 2.9); b.add(st, pd); }
  { const dr = new THREE.CylinderGeometry(4.75, 4.75, 7, 24); dr.translate(0, 18.5, F - 1.3); b.add(st, dr);
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; b.cyl(st, 0.24, 0.22, 5.6, Math.sin(a) * 4.95, 16.2, F - 1.3 + Math.cos(a) * 4.95, 8); }
    b.add(leadM, new THREE.LatheGeometry([[5.1, 0], [4.6, 1.6], [3.4, 3.0], [1.4, 4.2], [0.9, 4.4]].map(([r, y]) => new THREE.Vector2(r, y)), 32), 0, 22.0, F - 1.3);
    b.cyl(st, 0.9, 0.7, 1.4, 0, 26.4, F - 1.3, 12); b.add(leadM, new THREE.ConeGeometry(0.9, 1.2, 12).translate(0, 28.4, F - 1.3)); }
  b.done(G);
  { // the galleries behind: the mapped outline (true east/south of the tower), 16 m of stone under lead lanterns
    const O = [-222.6,-890.9, -204.6,-893.7, -205.9,-899.1, -191.5,-902.6, -196.1,-918.4, -203.3,-916.4, -213.7,-956.5, -268.0,-944.2, -270.4,-953.4, -311.7,-945.8, -320.3,-974.4, -363.1,-963.1, -353.2,-925.1, -343.1,-927.8, -328.4,-866.1, -314.6,-869.9, -313.3,-864.8, -234.5,-887.6];
    const sh = new THREE.Shape(); for (let i = 0; i < O.length; i += 2) i ? sh.lineTo(O[i], -O[i + 1]) : sh.moveTo(O[i], -O[i + 1]);
    const bb = new Build(), e = new THREE.ExtrudeGeometry(sh, { depth: 16.2, bevelEnabled: false }); e.rotateX(-Math.PI / 2); bb.add(st, e);
    const r = new THREE.ExtrudeGeometry(sh, { depth: 0.95, bevelEnabled: false }); r.rotateX(-Math.PI / 2); r.translate(0, 16.2, 0); bb.add(leadM, r);   // its top (17.15) clear of the pavilions' (17.0)
    // the top-lit galleries: every room has its own glazed lantern, pitched roofs of glass on iron bars in rows over the suites
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); g.fillStyle = '#' + mix(P.sky, P.text, 0.3).getHexString(); g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#' + mix(P.s1, P.crust, 0.4).getHexString(); g.lineWidth = 3; for (let i = 0; i <= 64; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke(); }
    const gt = new THREE.CanvasTexture(cv); gt.colorSpace = THREE.SRGBColorSpace; gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
    const sky = new THREE.MeshStandardMaterial({ map: gt, roughness: 0.25, metalness: 0.35, side: THREE.DoubleSide, emissive: new THREE.Color(1, 0.9, 0.75), emissiveMap: gt, emissiveIntensity: 0 }); sky.userData.k = 0.22; live.windowMats.push(sky);
    const inO = (x, z) => { let c = false; for (let i = 0, j = O.length - 2; i < O.length; j = i, i += 2) { const xi = O[i], zi = O[i + 1], xj = O[j], zj = O[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const A = 0.26, ca = Math.cos(A), sa = Math.sin(A), lan = (cx, cz, L, W, H) => {   // a pitched glass lantern on a low kerb, long axis along the suites
      const pos = [], uv = [], P2 = (u, v, y) => [cx + u * ca + v * sa, y, cz - u * sa + v * ca];
      const y0 = 17.15 + 0.6, a = P2(-L / 2, -W / 2, y0), b2 = P2(L / 2, -W / 2, y0), c = P2(L / 2, W / 2, y0), d = P2(-L / 2, W / 2, y0), r0 = P2(-L / 2, 0, y0 + H), r1 = P2(L / 2, 0, y0 + H);
      const tri = (p, q, r, uvs) => { pos.push(...p, ...q, ...r); uv.push(...uvs); };
      tri(a, b2, r1, [0, 0, L / 3, 0, L / 3, 1]); tri(a, r1, r0, [0, 0, L / 3, 1, 0, 1]); tri(c, d, r0, [0, 0, L / 3, 0, L / 3, 1]); tri(c, r0, r1, [0, 0, L / 3, 1, 0, 1]);
      tri(b2, c, r1, [0, 0, 1, 0, 0.5, 1]); tri(d, a, r0, [0, 0, 1, 0, 0.5, 1]);
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gg.computeVertexNormals(); bb.add(sky, gg);
      const k = new THREE.BoxGeometry(L + 0.6, 0.6, W + 0.6); k.rotateY(A); k.translate(cx, 17.15 + 0.3, cz); bb.add(leadM, k); };
    for (let u = -80; u <= 80; u += 15) for (let v = -60; v <= 60; v += 10) { const x = -265 + u * ca + v * sa, z = -920 - u * sa + v * ca;
      if ((x + 274) * -sa + (z + 876) * -ca > 26 && [[0, 0], [6, 0], [-6, 0], [0, 4], [0, -4]].every(([du, dv]) => inO(x + du * ca + dv * sa, z - du * sa + dv * ca))) lan(x, z, 11, 5, 1.9); }
    bb.done(TQ);
  }
  SIGHTS.natgallery = { at: tq2w(-232.5 - 0.2581 * 104, -780.0 - 0.9661 * 104), y: 20 };
}
// St Martin-in-the-Fields: the temple front with six Corinthian columns, the long body with two tiers of arched
// windows, and the steeple rising out of the roof: the square stages, the belfry, the clock with Westminster's time,
// the octagon and the obelisk spire with its ball and vane
{
  const glassW = boxMat({ color: mix(P.s0, P.blue, 0.2), rough: 0.25, metal: 0.3, bump: 0 }), winM = lit(mix(P.yellow, P.peach, 0.35), 0.5), leadM = boxMat({ color: mix(P.s1, P.o1, 0.4).lerp(P.blue, 0.06), rough: 0.6, metal: 0.4, bump: 0, tile: [1, 1], pat: 'lead', col2: mix(P.text, P.o2, 0.5) });
  const b = new Build(), st = portland, x0 = -163, x1 = -121, z0 = -911.3, z1 = -886, cz = (z0 + z1) / 2, H = 16.5, TX = -160;
  b.box(st, x1 - x0, 1.6, z1 - z0, (x0 + x1) / 2, 0, cz); b.box(st, x1 - x0, H, z1 - z0, (x0 + x1) / 2, 1.6, cz);
  b.box(st, x1 - x0 + 1.0, 1.0, z1 - z0 + 1.0, (x0 + x1) / 2, H + 0.6, cz);
  for (const z of [z0 + 0.3, z1 - 0.3]) for (let x = x0 + 0.5; x < x1; x += 0.45) b.cyl(st, 0.09, 0.12, 0.7, x, H + 1.6, z, 6);
  const rs = new THREE.Shape(); rs.moveTo(-(z1 - z0) / 2 + 0.6, 0); rs.lineTo((z1 - z0) / 2 - 0.6, 0); rs.lineTo(0, 5.5); rs.closePath();
  const rr = new THREE.ExtrudeGeometry(rs, { depth: x1 - x0 - 1, bevelEnabled: false }); rr.rotateY(Math.PI / 2); rr.translate(x0 + 0.5, H + 1.6, cz); b.add(leadM, rr);
  for (const [z, ry] of [[z0 - 0.05, Math.PI], [z1 + 0.05, 0]]) for (let i = 0; i < 5; i++) { const x = x0 + 5 + i * 8;
    for (const [y, h] of [[3.0, 4.6], [9.4, 5.4]]) { const g = new THREE.ShapeGeometry(archS(2.2, h), 8); g.rotateY(ry); g.translate(x, y, z); b.add(i % 2 ? winM : glassW, g); } }
  // the portico on its podium, with steps
  b.box(st, 8.2, 2.5, 20.0, -166.8, 0, cz); for (let i = 0; i < 5; i++) b.box(st, 1.0, 2.5 - i * 0.5, 22, -171.0 - i * 0.6, 0, cz);
  for (let i = 0; i < 6; i++) { const z = cz - 8.0 + i * 3.2; for (const x of [-169.6, -166.4]) { b.cyl(st, 0.62, 0.52, 11.4, x, 2.5, z, 16); b.add(st, new THREE.LatheGeometry([[0.52, 0], [0.8, 0.7], [0.95, 1.0]].map(([r, y]) => new THREE.Vector2(r, y)), 12), x, 13.9, z); } }
  b.box(st, 8.0, 2.6, 19.8, -167, 14.9, cz);
  { const tri = new THREE.Shape(); tri.moveTo(-10.0, 0); tri.lineTo(10.0, 0); tri.lineTo(0, 4.0); tri.closePath(); const pd = new THREE.ExtrudeGeometry(tri, { depth: 8.0, bevelEnabled: false }); pd.rotateY(Math.PI / 2); pd.translate(-171, 17.5, cz); b.add(st, pd);
    const arms = new THREE.CircleGeometry(1.0, 16); arms.rotateY(-Math.PI / 2); arms.translate(-171.05, 18.9, cz); b.add(M.gold, arms); }
  // the steeple: square stages from the roof, the belfry with urns, the clock stage, the octagon, the obelisk
  const S = 4.4;
  b.box(st, 2 * S, 30.0 - 17.6, 2 * S, TX, 17.6, cz); b.box(st, 2 * S + 0.6, 0.6, 2 * S + 0.6, TX, 30.0, cz);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, oc = new THREE.CircleGeometry(0.9, 16); oc.rotateY(a); oc.translate(TX + Math.sin(a) * (S + 0.02), 27.0, cz + Math.cos(a) * (S + 0.02)); b.add(M.window, oc); }
  b.box(st, 2 * S - 0.4, 9.0, 2 * S - 0.4, TX, 30.6, cz);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, g = new THREE.ShapeGeometry(archS(2.2, 6.2), 8); g.rotateY(a); g.translate(TX + Math.sin(a) * (S - 0.18), 31.6, cz + Math.cos(a) * (S - 0.18)); b.add(M.window, g);
    for (const d of [-1, 1]) b.box(st, 0.6, 7.6, 0.6, TX + Math.sin(a) * (S - 0.1) + Math.cos(a) * d * 1.7, 30.8, cz + Math.cos(a) * (S - 0.1) - Math.sin(a) * d * 1.7); }
  for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) b.add(st, new THREE.LatheGeometry([[0.3, 0], [0.5, 0.4], [0.3, 1.0], [0.08, 1.5]].map(([r, y]) => new THREE.Vector2(r, y)), 10), TX + sx * (S - 0.4), 39.6, cz + sz * (S - 0.4));
  b.box(st, 2 * S - 0.8, 0.5, 2 * S - 0.8, TX, 39.6, cz); b.box(st, 2 * S - 1.6, 4.4, 2 * S - 1.6, TX, 40.1, cz);
  // the four dials with hands that keep London's time
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d');
  cx.fillStyle = '#' + mix(P.sub0, P.blue, 0.25).getHexString(); cx.beginPath(); cx.arc(128, 128, 126, 0, 7); cx.fill();
  cx.strokeStyle = cx.fillStyle = '#' + mix(P.yellow, P.peach, 0.3).getHexString(); cx.lineWidth = 6; cx.beginPath(); cx.arc(128, 128, 120, 0, 7); cx.stroke();
  cx.font = '600 26px Georgia, serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { const a = i * Math.PI / 6; cx.save(); cx.translate(128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100); cx.rotate(a); cx.fillText(n, 0, 0); cx.restore(); });
  const dt = new THREE.CanvasTexture(cv); dt.colorSpace = THREE.SRGBColorSpace; dt.anisotropy = 8;
  const dial = new THREE.MeshStandardMaterial({ map: dt, roughness: 0.6, emissive: new THREE.Color(1, 0.92, 0.8), emissiveMap: dt, emissiveIntensity: 0 }); dial.userData.k = 0.4; live.windowMats.push(dial);
  const SG = new THREE.Group(); TQ.add(SG); const hands = [], R = S - 0.8;
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, nx = Math.sin(a), nz = Math.cos(a);
    const d = new THREE.CircleGeometry(1.4, 32); d.rotateY(a); d.translate(TX + nx * (R + 0.03), 42.0, cz + nz * (R + 0.03)); SG.add(new THREE.Mesh(d, dial));
    const hg = new THREE.Group(); hg.position.set(TX + nx * (R + 0.08), 42.0, cz + nz * (R + 0.08)); hg.rotation.y = a; SG.add(hg);
    const hand = (L, w) => { const g = new THREE.BoxGeometry(w, L, 0.05); g.translate(0, L / 2 - 0.15, 0); const m = new THREE.Mesh(g, M.gold); hg.add(m); return m; };
    hands.push({ h: hand(0.85, 0.12), m: hand(1.2, 0.08) }); }
  live.stmClock = hands;
  // the octagon with its arches and paired columns, the small stage with ovals, the obelisk, the ball and the vane
  const oct = new THREE.CylinderGeometry(2.7, 2.9, 5.0, 8); oct.rotateY(Math.PI / 8); oct.translate(TX, 44.5 + 2.5, cz); b.add(st, oct);
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, g = new THREE.ShapeGeometry(archS(1.2, 3.4), 6); g.rotateY(a); g.translate(TX + Math.sin(a) * 2.62, 45.0, cz + Math.cos(a) * 2.62); b.add(M.window, g);
    const ca = a + Math.PI / 8; b.cyl(st, 0.16, 0.14, 4.4, TX + Math.sin(ca) * 3.0, 44.6, cz + Math.cos(ca) * 3.0, 6); }
  const o2 = new THREE.CylinderGeometry(1.9, 2.4, 2.0, 8); o2.rotateY(Math.PI / 8); o2.translate(TX, 50.0, cz); b.add(st, o2);
  const ob = new THREE.CylinderGeometry(0.15, 1.75, 7.0, 8); ob.rotateY(Math.PI / 8); ob.translate(TX, 51.0 + 3.5, cz); b.add(st, ob);
  { const ball = new THREE.SphereGeometry(0.45, 12, 8); ball.translate(TX, 58.4, cz); b.add(M.gold, ball); b.box(M.gold, 0.08, 1.8, 0.08, TX, 58.8, cz); const v = new THREE.PlaneGeometry(1.0, 0.5); v.translate(TX + 0.5, 60.2, cz); b.add(M.gold, v); }
  b.done(TQ);
  SIGHTS.stmartin = { at: tq2w(TX, cz), y: 30 };
}

//<RAILWAY>
// ---------------------------------------------------------------------------------------------- the railway and its trains
// King's Cross and St Pancras: the ground's cut-outs, the tracks and platforms come from the map (META.stations, META.rails),
// the trains from the timetable (trains.js, data/trains.json). King's Cross: platforms at street level, the rails 1.1 m
// below, sloping down into the Gasworks Tunnel. St Pancras: everything on the deck SPY above the street.
// St Pancras' own axes: u along the front towards the east-north-east, v along the tracks (origin: the station's south-east corner)
export const RAIL = { tt: null, SPY: 6.3, KY: -1.1, show: [], local: 0,
  vSP: (x, z) => (x + 400.91) * -0.55704 + (z + 3245.09) * -0.83048, uSP: (x, z) => (x + 400.91) * 0.83048 - (z + 3245.09) * 0.55704 };
{
  const D = await fetch('data/trains.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (D) { RAIL.D = D; RAIL.tt = makeTimetable(D); startLive(D);
    // Eurostar's trains draw up to the buffers, 36 m further in than the map's stopping points
    for (const k in D.tracks) if (k[0] === '2') { const c = D.tracks[k], d = RAIL.vSP(...c[0]) - 47.5; c.unshift([c[0][0] + 0.55704 * d, c[0][1] + 0.83048 * d]); } }
}
const railY = (st, z) => {   // the top of the rails; at King's Cross down to 5.2 m below the street at the portal (z = -3767)
  if (st) return RAIL.SPY + RAIL.KY;
  const u = Math.min(1, Math.max(0, (-3682 - z) / 85)); return RAIL.KY - 4.1 * u * u * (3 - 2 * u);
};
const shapeOf = (rings) => { const s = new THREE.Shape(rings[0].map(([x, z]) => new THREE.Vector2(x, -z))); s.holes = rings.slice(1).map((h) => new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z)))); return s; };
const flatOf = (rings) => { const g = new THREE.ShapeGeometry(shapeOf(rings)); g.rotateX(-Math.PI / 2); return g; };
// the vertical faces along a set of rings, from yTop down to yBot(x, z); inward: they face into the ring (a trench)
function curtain(b, mat, rings, yTop, yBot, inward) {
  for (const r0 of rings) {
    const pos = [], n = r0.length;
    for (let i = 0; i < n; i++) {
      const a = r0[i], c = r0[(i + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]), k = Math.max(1, Math.ceil(L / 12));
      for (let j = 0; j < k; j++) {
        const p = [a[0] + (c[0] - a[0]) * j / k, a[1] + (c[1] - a[1]) * j / k], q = [a[0] + (c[0] - a[0]) * (j + 1) / k, a[1] + (c[1] - a[1]) * (j + 1) / k];
        const A = [p[0], yTop, p[1]], B = [q[0], yTop, q[1]], C = [q[0], yBot(...q), q[1]], E = [p[0], yBot(...p), p[1]];
        pos.push(...A, ...E, ...C, ...A, ...C, ...B);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); b.add(mat, g);
  }
}
const ringArea = (r) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
if (META.stations) {
  const b = new Build(), S = META.stations;
  const ballast = boxMat({ map: tex('kx_ballast'), tile: [2.6, 2.6], color: mix(P.o2, P.teal, 0.25), rough: 1, bump: 0.05 });
  const paving = RAIL.paving = boxMat({ map: tex('kx_platform'), tile: [3, 3], color: mix(P.o2, P.text, 0.35), rough: 0.8, bump: 0.01 });
  const hall = boxMat({ map: tex('kx_floor'), tile: [5, 5], color: mix(P.o2, P.text, 0.55), rough: 0.38, bump: 0.008 }); live.flood.push([paving, 0.3], [hall, 0.34]); RAIL.floorDay = [[paving, 0.1], [hall, 0.24]];
  const edge = boxMat({ map: tex('ashlar'), tile: [3, 1.2], color: mix(P.o0, P.s1, 0.4), rough: 0.95, side: THREE.DoubleSide });
  const white = new THREE.MeshStandardMaterial({ color: mix(P.text, P.o2, 0.15), roughness: 0.7 }), yellow = new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.o2, 0.2), roughness: 0.7 });
  const railM = new THREE.MeshStandardMaterial({ color: mix(P.o1, P.peach, 0.15), metalness: 0.85, roughness: 0.32 });
  const sleeperM = new THREE.MeshStandardMaterial({ color: mix(P.s2, P.o1, 0.4), roughness: 0.95 });
  for (const [st, o] of [[0, S.kx], [1, S.sp]]) {
    const top = st ? RAIL.SPY : 0;
    for (const p of o.floor) {   // stone slabs in the halls, smaller paving on the platforms
      let L = [...flatOf(p).toNonIndexed().attributes.position.array]; const G = (l, m) => { if (!l.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(l, 3)); g.computeVertexNormals(); b.add(m, g, 0, top, 0); };
      const S_ = (x, z) => 0.99662 * (x + 311.7) - 0.08211 * (z + 3319.5), T_ = (x, z) => -0.08211 * (x + 311.7) - 0.99662 * (z + 3319.5);
      if (st) { const V_ = (x, z) => RAIL.vSP(x, z), [n, f] = cutBy(L, (x, z) => 47 - V_(x, z)); G(n, hall); G(f, paving); continue; }
      const [w, e] = cutBy(L, (x, z) => -42.35 - S_(x, z)), [w1, w2] = cutBy(w, (x, z) => 160 - T_(x, z)), [e1, e2] = cutBy(e, (x, z) => 30 - T_(x, z)); G([...w1, ...e1], hall); G([...w2, ...e2], paving);
    }
    for (const p of o.bed) {   // the ballast follows the rails' slope: a fine mesh, its heights set point by point
      let g = flatOf(p); if (!st) g = new THREE.BufferGeometry().copy(tess(g, 14));
      const a = g.attributes.position; for (let i = 0; i < a.count; i++) a.setY(i, railY(st, a.getZ(i)) - 0.32);
      g.computeVertexNormals(); b.add(ballast, g); curtain(b, edge, p, top, (x, z) => railY(st, z) - 0.35);
    }
    if (st) for (const p of o.deck) curtain(b, RAIL.deckWall = boxMat({ map: tex('spx_red'), tile: [2.4, 2.4], color: mix(P.maroon, P.peach, 0.3).lerp(P.s1, 0.25), rough: 0.9, side: THREE.DoubleSide }), p, top, () => 0);
  }
  // rails: a ribbon with a head on each side of the centre line; sleepers every 0.7 m
  const sl = [];
  for (const r of META.rails) {
    if (r.tun) continue;
    for (const side of [-0.7525, 0.7525]) {
      const pos = [], c = r.c;
      for (let i = 0; i + 1 < c.length; i++) {
        const [x0, z0] = c[i], [x1, z1] = c[i + 1], L = Math.hypot(x1 - x0, z1 - z0) || 1, k = r.st ? 1 : Math.max(1, Math.ceil(L / 12)), nx = -(z1 - z0) / L, nz = (x1 - x0) / L;
        for (let j = 0; j < k; j++) {
          const at = (u, off, dy) => { const x = x0 + (x1 - x0) * u + nx * (side + off), z = z0 + (z1 - z0) * u + nz * (side + off); return [x, railY(r.st, z) + dy, z]; };
          const u0 = j / k, u1 = (j + 1) / k, w = 0.036;
          for (const [o0, y0, o1, y1] of [[-w, 0, w, 0], [w, 0, w, -0.16], [-w, -0.16, -w, 0]]) {
            const A = at(u0, o0, y0), B = at(u1, o0, y0), C = at(u1, o1, y1), E = at(u0, o1, y1); pos.push(...A, ...C, ...B, ...A, ...E, ...C);
          }
        }
        for (let s = 0.35; s < L; s += 0.7) { const z = z0 + (z1 - z0) * s / L; sl.push([x0 + (x1 - x0) * s / L, railY(r.st, z) - 0.3, z, Math.atan2(nx, nz)]); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); railM.side = THREE.DoubleSide; b.add(railM, g);
    }
  }
  const half = sl.filter((_, i) => true), sg = new THREE.BoxGeometry(0.25, 0.14, 2.5); sg.translate(0, 0.07, 0);
  const sm = new THREE.InstancedMesh(sg, sleeperM, half.length), M4 = new THREE.Matrix4(), QQ = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);
  half.forEach(([x, y, z, a], i) => sm.setMatrixAt(i, M4.compose(new THREE.Vector3(x, y, z), QQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), ONE)));
  sm.receiveShadow = true; sm.computeBoundingSphere(); WEST.add(sm);
  // the platforms' edges: a white coping line and the yellow line behind it
  const inBed = (st, x, z) => { for (const [rs] of st ? S.sp.bed.map((q) => [q]) : S.kx.bed.map((q) => [q])) { let c = false; for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } if (c) return true; } return false; };
  if (RAIL.D) for (const [st, , ring] of RAIL.D.plats) {
    const top = st ? RAIL.SPY : 0, cw = ringArea(ring) > 0 ? 1 : -1;
    for (let i = 0; i + 1 < ring.length; i++) {
      const [x0, z0] = ring[i], [x1, z1] = ring[i + 1], L = Math.hypot(x1 - x0, z1 - z0); if (L < 2.5) continue;
      const ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx = -uz * cw, nz = ux * cw, mx_ = (x0 + x1) / 2, mz = (z0 + z1) / 2;   // n points into the platform
      if (!inBed(st, mx_ - nx * 1.6, mz - nz * 1.6)) continue;
      for (const [d, w, m] of [[0.12, 0.2, white], [0.85, 0.1, yellow]]) { const g = new THREE.PlaneGeometry(L, w); g.rotateX(-Math.PI / 2); g.rotateY(Math.atan2(-uz, ux)); b.add(m, g, mx_ + nx * d, top + 0.012, mz + nz * d); }
    }
  }
  b.done(WEST, false);
}
// cuts flat triangles [x, y, z, ...] along the line f(x, z) = 0: [where f > 0, where f < 0]
function cutBy(a, f) {
  const out = [[], []];
  for (let i = 0; i < a.length; i += 9) for (const [o, sg] of [[out[0], 1], [out[1], -1]]) {
    const q = []; for (let k = 0; k < 3; k++) { const A = [a[i + k * 3], a[i + k * 3 + 2]], B = [a[i + (k + 1) % 3 * 3], a[i + (k + 1) % 3 * 3 + 2]], fa = sg * f(...A), fb = sg * f(...B); if (fa >= 0) q.push(A); if ((fa > 0) !== (fb > 0) && fa !== fb) { const u = fa / (fa - fb); if (u > 0 && u < 1) q.push([A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u]); } }
    for (let k = 1; k + 1 < q.length; k++) for (const p of [q[0], q[k], q[k + 1]]) o.push(p[0], 0, p[1]);
  }
  return out;
}
// splits a flat mesh's triangles until no side is longer than `max`
function tess(g, max) {
  g = g.index ? g.toNonIndexed() : g; const a = g.attributes.position.array, st = [], out = [];
  for (let i = 0; i < a.length; i += 9) st.push([[a[i], a[i + 2]], [a[i + 3], a[i + 5]], [a[i + 6], a[i + 8]]]);
  while (st.length) {
    const t = st.pop(), d = [0, 1, 2].map((i) => Math.hypot(t[i][0] - t[(i + 1) % 3][0], t[i][1] - t[(i + 1) % 3][1])), m = d.indexOf(Math.max(...d));
    if (d[m] <= max) { for (const p of t) out.push(p[0], 0, p[1]); continue; }
    const A = t[m], B = t[(m + 1) % 3], C = t[(m + 2) % 3], H = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]; st.push([A, H, C], [H, B, C]);
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return o;
}

// the fleets: cars per train (whole, and half when two share a platform), the car's length, the nose, the livery
const FLEET = {
  LNER: { n: 9, h: 5, L: 26, nose: 5.5, body: mix(P.text, P.o2, 0.12), low: mix(P.red, P.maroon, 0.35), top: mix(P.o2, P.text, 0.3), door: mix(P.red, P.maroon, 0.35), front: mix(P.red, P.maroon, 0.35), swoosh: true },
  'Lumo (East Coast)': { n: 5, h: 5, L: 26, nose: 5.5, body: mix(P.blue, P.sapph, 0.35).lerp(P.crust, 0.15), low: mix(P.blue, P.crust, 0.35), top: mix(P.blue, P.crust, 0.2), door: P.sky, front: mix(P.blue, P.crust, 0.25) },
  'Hull Trains': { n: 5, h: 5, L: 26, nose: 5.5, body: mix(P.blue, P.crust, 0.62), low: mix(P.mauve, P.blue, 0.4), top: mix(P.blue, P.crust, 0.7), door: mix(P.mauve, P.pink, 0.4), front: mix(P.blue, P.crust, 0.6) },
  'Grand Central': { n: 5, h: 5, L: 23.4, nose: 2.6, body: mix(P.crust, P.s1, 0.35), low: mix(P.peach, P.yellow, 0.25), top: mix(P.crust, P.s0, 0.5), door: mix(P.peach, P.yellow, 0.2), front: mix(P.crust, P.s1, 0.3) },
  'Great Northern': { n: 8, h: 4, L: 20.4, nose: 1.1, body: mix(P.text, P.o2, 0.2), low: mix(P.blue, P.crust, 0.3), top: mix(P.o1, P.o2, 0.5), door: mix(P.blue, P.sky, 0.3), front: mix(P.yellow, P.peach, 0.2) },
  Thameslink: { n: 8, h: 8, L: 20.3, nose: 1.6, body: mix(P.o2, P.text, 0.55), low: mix(P.blue, P.o1, 0.4), top: mix(P.o1, P.o2, 0.4), door: mix(P.sky, P.blue, 0.4), front: mix(P.yellow, P.peach, 0.2) },
  EMR: { n: 5, h: 5, L: 23.4, nose: 2.4, body: mix(P.mauve, P.crust, 0.62), low: mix(P.o2, P.text, 0.3), top: mix(P.mauve, P.crust, 0.75), door: mix(P.mauve, P.text, 0.35), front: mix(P.mauve, P.crust, 0.6) },
  Southeastern: { n: 6, h: 6, L: 20.3, nose: 3.8, body: mix(P.blue, P.crust, 0.6), low: mix(P.blue, P.crust, 0.75), top: mix(P.blue, P.crust, 0.7), door: mix(P.yellow, P.o2, 0.45), front: mix(P.crust, P.s0, 0.5) },
  Eurostar: { n: 16, h: 16, L: 24.9, nose: 7.5, body: mix(P.o2, P.text, 0.6), low: mix(P.blue, P.crust, 0.4), top: mix(P.blue, P.crust, 0.5), door: mix(P.blue, P.sky, 0.25), front: mix(P.blue, P.crust, 0.35) },
};
const TR = { by: {}, W: 2.76, H: 3.72 };
{
  // the cross-section, from the skirt round over the roof: [across (−1..1), height above the rail]
  const SEC = [[-0.86, 0.32], [-0.97, 0.75], [-1, 1.2], [-1, 2.3], [-0.95, 2.9], [-0.82, 3.35], [-0.55, 3.62], [0, 3.72], [0.55, 3.62], [0.82, 3.35], [0.95, 2.9], [1, 2.3], [1, 1.2], [0.97, 0.75], [0.86, 0.32]];
  // a car lofted along x, its nose (if any) at the +x end: the section shrinks towards a rounded tip low above the rail
  const car = (L, nose) => {
    const xs = [], n = nose ? 10 : 0, x1 = L / 2 - 0.12;
    xs.push([-x1, 1, 1]); xs.push([nose ? x1 - nose : x1, 1, 1]);
    for (let i = 1; i <= n; i++) { const u = i / n, e = nose > 2 ? 1.75 : 3; const k = Math.pow(1 - Math.pow(u, e), nose > 2 ? 0.62 : 0.35); xs.push([x1 - nose + nose * u, 0.32 + 0.68 * Math.pow(1 - Math.pow(u, e + 0.6), 0.5), nose > 2 ? 0.3 + 0.7 * k : 0.72 + 0.28 * k]); }
    const pos = [], uv = [], m = SEC.length;
    const pt = (i, j) => { const [x, w, h] = xs[i], [a, y] = SEC[j]; const yy = 0.32 + (y - 0.32) * h; return [x, yy, a * TR.W / 2 * w]; };
    const vv = (p) => [(p[0] + L / 2) / L, (p[1] - 0.32) / 3.4];
    const tri = (A, B, C) => { pos.push(...A, ...B, ...C); uv.push(...vv(A), ...vv(B), ...vv(C)); };
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < m; j++) { const A = pt(i, j), B = pt(i + 1, j), C = pt(i + 1, j + 1), E = pt(i, j + 1); tri(A, C, B); tri(A, E, C); }
    for (const [i, s] of [[0, -1], [xs.length - 1, 1]]) { const c = [xs[i][0], 1.4, 0]; for (let j = 0; j + 1 < m; j++) { const A = pt(i, j), B = pt(i, j + 1); s > 0 ? tri(c, A, B) : tri(c, B, A); } }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g = mergeVertices(g); g.computeVertexNormals(); g = strip(g);
    // bogies and, on the middle cars' roofs, air conditioning
    const parts = [g], box = (w, h, d, x, y, z) => { const q = strip(new THREE.BoxGeometry(w, h, d)); q.translate(x, y, z); const u = q.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, 0.5, y > 3 ? 0.985 : 0.012); parts.push(q); };
    for (const s of [-1, 1]) { const bx = s * (L / 2 - 4.2); box(3.2, 0.55, 2.3, bx, 0.45, 0); for (const w of [-1.25, 1.25]) for (const z of [-0.75, 0.75]) { const q = strip(new THREE.CylinderGeometry(0.44, 0.44, 0.13, 14)); q.rotateX(Math.PI / 2); q.translate(bx + w, 0.44, z); const u = q.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, 0.5, 0.012); parts.push(q); } }
    if (!nose) for (const s of [-1, 1]) box(3.4, 0.22, 1.7, s * L * 0.22, 3.72, 0);
    return mergeGeometries(parts);
  };
  const css = (c) => '#' + c.getHexString(), CW = 1024, CH = 160;
  const paint = (F, nose) => {
    const mk = () => { const c = document.createElement('canvas'); c.width = CW; c.height = CH; return [c, c.getContext('2d')]; }, [cv, g] = mk(), [ce, e] = mk();
    const X = (m) => m / F.L * CW, Y = (h) => CH - (h - 0.32) / 3.4 * CH;   // metres to pixels
    const R = (q, col, x0, x1, y0, y1) => { q.fillStyle = col; q.fillRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1)); };
    e.fillStyle = '#000'; e.fillRect(0, 0, CW, CH);
    R(g, css(F.body), 0, F.L, 0.3, 3.8); R(g, css(F.low), 0, F.L, 0.3, 1.22); R(g, css(F.top), 0, F.L, 3.1, 3.8); R(g, css(mix(P.crust, P.s0, 0.4)), 0, F.L, 0.3, 0.62);
    const end = nose ? F.L - F.nose - (F.nose > 2 ? 1.2 : 1.0) : F.L - 0.6, glass = css(mix(P.crust, P.base, 0.5)), rnd = mulberry(7 + (nose ? 1 : 0));
    R(g, glass, 0.6, end, 1.98, 2.86);                                                        // the window band
    const doors = F.L > 22 ? [1.5, nose ? end - 1.4 : F.L - 1.5] : [F.L * 0.27, F.L * 0.73];
    for (let x = 0.9; x < end - 1; x += 1.9) if (!doors.some((d) => x + 1.6 > d - 0.8 && x < d + 0.8)) { R(g, css(mix(P.base, P.blue, 0.12)), x, x + 1.55, 2.04, 2.8); R(e, `rgba(255,${222 + rnd() * 18 | 0},${178 + rnd() * 25 | 0},${0.75 + rnd() * 0.25})`, x, x + 1.55, 2.04, 2.8); }
    for (const d of doors) { R(g, css(F.door), d - 0.68, d + 0.68, 1.0, 3.02); R(g, glass, d - 0.42, d + 0.42, 1.95, 2.8); R(e, 'rgb(230,205,165)', d - 0.42, d + 0.42, 1.95, 2.8); g.fillStyle = css(P.crust); g.fillRect(X(d) - 1, Y(3.02), 2, Y(1.0) - Y(3.02)); }
    if (F.swoosh && !nose) R(g, css(F.low), 0, F.L, 1.22, 1.3);
    if (nose) {
      const t = F.L - F.nose; g.fillStyle = css(F.front);
      g.beginPath(); g.moveTo(X(t - 2.4), Y(0.62)); g.lineTo(X(t - (F.nose > 2 ? 0.2 : 0.1)), Y(3.8)); g.lineTo(CW, Y(3.8)); g.lineTo(CW, Y(0.62)); g.closePath(); g.fill();
      if (F.nose > 2) { g.fillStyle = css(P.crust); g.beginPath(); g.moveTo(X(t + F.nose * 0.22), Y(3.55)); g.lineTo(X(t + F.nose * 0.6), Y(3.1)); g.lineTo(X(t + F.nose * 0.68), Y(2.45)); g.lineTo(X(t + F.nose * 0.3), Y(2.3)); g.lineTo(X(t + F.nose * 0.05), Y(2.75)); g.closePath(); g.fill(); }
      else R(g, css(P.crust), F.L - F.nose * 0.55, F.L, 2.0, 3.1);
    }
    { const m = document.createElement('canvas'); m.width = CW; m.height = CH; const q = m.getContext('2d'); q.globalAlpha = 0.3; q.drawImage(cv, 0, 0); q.globalCompositeOperation = 'lighter'; q.globalAlpha = 1; q.drawImage(ce, 0, 0); e.globalCompositeOperation = 'copy'; e.drawImage(m, 0, 0); }   // the hall's light on its sides
    const T = (c, srgb) => { const x = new THREE.CanvasTexture(c); x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8; return x; };
    const m = new THREE.MeshStandardMaterial({ map: T(cv), roughness: 0.32, metalness: 0.25, emissiveMap: T(ce), emissive: new THREE.Color(1, 0.93, 0.8), emissiveIntensity: 0.25 });
    TR.mats.push(m); return m;
  };
  TR.mats = [];
  for (const op in FLEET) {
    const F = FLEET[op], mk = (nose, n) => { const m = new THREE.InstancedMesh(car(F.L, nose ? F.nose : 0), paint(F, nose), n); m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; WEST.add(m); return m; };
    TR.by[op] = { mid: mk(false, 110), end: mk(true, 30) };
  }
  const lg = new THREE.SphereGeometry(0.13, 8, 6);
  const lt = (col) => { const m = new THREE.InstancedMesh(lg, new THREE.MeshBasicMaterial({ color: col }), 120); m.count = 0; m.frustumCulled = false; WEST.add(m); return m; };
  TR.white = lt(mix(P.text, P.yellow, 0.25)); TR.red = lt(P.red);
}
const wayCum = new Map();
function onWay(c, s, out) {   // the point s metres along a polyline (beyond its end: straight on)
  let cum = wayCum.get(c); if (!cum) { cum = [0]; for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1])); wayCum.set(c, cum); }
  let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const u = (s - cum[lo]) / (cum[hi] - cum[lo] || 1); out[0] = c[lo][0] + (c[hi][0] - c[lo][0]) * u; out[1] = c[lo][1] + (c[hi][1] - c[lo][1]) * u; out.end = cum[cum.length - 1]; return out;
}
const trA = [0, 0], trB = [0, 0], trM = new THREE.Matrix4(), trP = new THREE.Vector3(), trS = new THREE.Vector3(1, 1, 1), trX = new THREE.Vector3(), trY = new THREE.Vector3(), trZ = new THREE.Vector3();
function updateTrains(ms, off, night) {
  if (!RAIL.tt) return;
  RAIL.local = ms + off;
  const list = RAIL.show = RAIL.tt.now(RAIL.local), n = {}; let iw = 0, ir = 0;
  for (const op in TR.by) n[op] = [0, 0];
  for (const x of list) {
    const s = x.s, F = FLEET[s.op], T = TR.by[s.op], way = RAIL.D.tracks[(s.st === 0 ? 0 : s.plat >= 5 && s.plat <= 10 ? 2 : 1) + ':' + s.plat]; if (!F || !way) continue;
    const cars = s.half ? F.h : F.n, first = 1.5 + x.dist + (s.slot ? 5 * 26 + 8 : 0);   // the train's inner end, metres from the stop at the buffers
    for (let i = 0; i < cars; i++) {
      const mid = first + (i + 0.5) * F.L; onWay(way, mid - F.L * 0.34, trA); onWay(way, mid + F.L * 0.34, trB);
      if (mid + F.L / 2 > trA.end) break;
      const ya = railY(s.st, trA[1]), yb = railY(s.st, trB[1]), isEnd = i === 0 || i === cars - 1, flip = i === 0 ? -1 : 1;   // the noses point outwards
      trX.set(trB[0] - trA[0], yb - ya, trB[1] - trA[1]).normalize().multiplyScalar(flip); trZ.crossVectors(trX, up).normalize(); trY.crossVectors(trZ, trX);
      trM.makeBasis(trX, trY, trZ).setPosition((trA[0] + trB[0]) / 2, (ya + yb) / 2, (trA[1] + trB[1]) / 2);
      const c = n[s.op]; if (isEnd) { if (c[1] < 30) T.end.setMatrixAt(c[1]++, trM); } else if (c[0] < 110) T.mid.setMatrixAt(c[0]++, trM);
      if (isEnd) {   // white in front, red behind; a waiting train shows red at the buffers and white towards the line
        const lead = x.phase === 'in' ? i === 0 : i === cars - 1, set = lead ? TR.white : TR.red;
        for (const d of [-0.85, 0.85]) { trP.set(F.L / 2 - F.nose * (F.nose > 2 ? 0.28 : 0.05), F.nose > 2 ? 1.25 : 1.15, d * (F.nose > 2 ? 0.98 : 1)).applyMatrix4(trM); m4.makeTranslation(trP.x, trP.y, trP.z); const k = lead ? iw++ : ir++; if (k < 120) set.setMatrixAt(k, m4); }
      }
    }
  }
  for (const op in TR.by) { const T = TR.by[op]; T.mid.count = n[op][0]; T.end.count = n[op][1]; T.mid.instanceMatrix.needsUpdate = T.end.instanceMatrix.needsUpdate = true; }
  TR.white.count = Math.min(120, iw); TR.red.count = Math.min(120, ir); TR.white.instanceMatrix.needsUpdate = TR.red.instanceMatrix.needsUpdate = true;
  for (const m of TR.mats) m.emissiveIntensity = 0.22 + 0.75 * night;
}
//</RAILWAY>
//<KINGSX>
// ---------------------------------------------------------------------------------------------- King's Cross, by hand
// Lewis Cubitt 1852, the western concourse John McAslan + Arup 2012. Measured from the engineers' sections (The Arup Journal
// 2/2012), the listing text and OpenStreetMap. The group's frame: x metres east, z minus the metres north along the
// platforms (T below), y above the platforms = the street. The arcade wall between the two sheds stands on x = -9.
export const KXS = { g: new THREE.Group(), tick: [], people: null };
const kxBoards = [];
const rowsOf = (n, f) => Array.from({ length: n }, (_, i) => f(i));
// a wall in the plane of the tracks: outline [t, y] with holes, its west face on x = s, `th` thick towards the east
function wallS(b, mat, outline, holes, s, th) {
  const sh = new THREE.Shape(outline.map(([t, y]) => new THREE.Vector2(t, y))); sh.holes = holes;
  const e = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false, curveSegments: 10 }); e.rotateY(Math.PI / 2); return b.add(mat, e, s, 0, 0);
}
// a wall across: outline [x, y], from z backwards (to the north)
function wallT(b, mat, outline, holes, z, th) {
  const sh = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))); sh.holes = holes;
  return b.add(mat, new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false, curveSegments: 28 }), 0, 0, z - th);
}
const rectP = (x0, x1, y0, y1) => new THREE.Path([[x0, y0], [x0, y1], [x1, y1], [x1, y0]].map((p) => new THREE.Vector2(...p)));
const roundP = (x, w, y0, y1) => { const p = new THREE.Path(), r = w / 2; p.moveTo(x - r, y0); p.lineTo(x - r, y1 - r); p.absarc(x, y1 - r, r, Math.PI, 0, true); p.lineTo(x + r, y0); p.closePath(); return p; };
const segP = (x, w, y0, ys, yc) => { const h = w / 2, f = yc - ys, R = (h * h + f * f) / (2 * f), a = Math.asin(h / R), p = new THREE.Path(); p.moveTo(x - h, y0); p.lineTo(x - h, ys); p.absarc(x, yc - R, R, Math.PI / 2 + a, Math.PI / 2 - a, true); p.lineTo(x + h, y0); p.closePath(); return p; };
const canvasTex = (w, h, draw, srgb = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const hex = (c) => '#' + c.getHexString();
// ---- shared by both stations: sash windows (dark, or lit after dark), shop fronts, dials, people
const sashMat = (k, cols = 3, rows = 4, frame = mix(P.text, P.o2, 0.15), arch = false) => {
  const pt = (em) => canvasTex(96, 144, (g, w, h) => {
    g.fillStyle = em ? '#000' : hex(frame); g.fillRect(0, 0, w, h); const m = 7, cw = (w - m) / cols, ch = (h - m) / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const v = 0.8 + 0.2 * Math.sin(i * 7 + j * 3); g.fillStyle = em ? `rgb(${255 * v | 0},${214 * v | 0},${150 * v | 0})` : hex(mix(P.crust, P.blue, 0.12 + 0.08 * j / rows)); g.fillRect(m * 0.8 + i * cw, m * 0.8 + j * ch + (j >= rows / 2 ? 3 : 0), cw - 4, ch - 4); }
  });
  const m = new THREE.MeshStandardMaterial({ map: pt(false), emissiveMap: pt(true), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.25, metalness: 0.2 }); m.userData.k = k; live.windowMats.push(m); return m;
};
const texMat = (name, k, o = {}) => { const t = tex(name), m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.4, ...o }); m.userData.k = k; live.windowMats.push(m); return m; };
const sashes = [sashMat(0.02), sashMat(0.75), sashMat(0.03), sashMat(0.5)], shopM = texMat('kx_shops', 0.95);
live.dayGlow = [[shopM, 0.45]]; live.dayFlood = [];   // what the electric light inside keeps bright by day too
// a plane whose picture repeats: w × h metres, one picture every `per` metres, facing +z before ry
function strip2(b, mat, w, h, per, x, y, z, ry) { const g = new THREE.PlaneGeometry(w, h); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) * Math.max(1, Math.round(w / per))); g.translate(0, h / 2, 0); g.rotateY(ry); g.translate(x, y, z); mat.map.wrapS = THREE.RepeatWrapping; if (mat.emissiveMap) mat.emissiveMap.wrapS = THREE.RepeatWrapping; b.add(mat, g); }
const railDial = (face, ink, num = 'bold 44px Georgia, serif', bars = true) => {
  const t = canvasTex(512, 512, (g) => {
    g.fillStyle = face; g.beginPath(); g.arc(256, 256, 254, 0, 7); g.fill(); g.strokeStyle = g.fillStyle = ink; g.lineWidth = 10; g.beginPath(); g.arc(256, 256, 248, 0, 7); g.stroke();
    if (bars) { g.lineWidth = 2; g.globalAlpha = 0.5; for (const r of [60, 130]) { g.beginPath(); g.arc(256, 256, r, 0, 7); g.stroke(); } g.globalAlpha = 1; }
    for (let i = 0; i < 60; i++) { const a = i * Math.PI / 30, r = i % 5 ? 3 : 6; g.beginPath(); g.arc(256 + Math.sin(a) * 228, 256 - Math.cos(a) * 228, r, 0, 7); g.fill(); }
    g.font = num; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { const a = i * Math.PI / 6; g.save(); g.translate(256 + Math.sin(a) * 186, 256 - Math.cos(a) * 186); g.rotate(a); g.fillText(n, 0, 0); g.restore(); });
  });
  const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color(1, 0.97, 0.9), emissiveIntensity: 0, roughness: 0.5 }); m.userData.k = 0.85; live.windowMats.push(m); return m;
};
function railClock(grp, mat, r, x, y, z, ry, hm = M.dark) {   // a dial with live hands, facing +z before ry
  const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; grp.add(p); p.add(new THREE.Mesh(new THREE.CircleGeometry(r, 40), mat));
  const hand = (L, w) => { const g = new THREE.BoxGeometry(w, L, 0.04); g.translate(0, L / 2 - r * 0.12, r * 0.03 + 0.03); const m = new THREE.Mesh(g, hm); p.add(m); return m; };
  (live.stmClock ||= []).push({ h: hand(r * 0.66, r * 0.09), m: hand(r * 0.96, r * 0.055) });
}
{
  const g = KXS.g; g.position.set(-311.7, 0, -3319.5); g.rotation.y = Math.asin(0.08211); WEST.add(g); g.updateMatrixWorld(true);
  KXS.at = (s, t, y = 0) => [-311.7 + 0.99662 * s - 0.08211 * t, y, -3319.5 - 0.08211 * s - 0.99662 * t];
  const b = new Build(), n = new Build();   // n: glass and lights, without a shadow
  const brick = (dark, glow) => { const m = boxMat({ map: tex('kx_stock'), tile: [1.7, 1.7], color: mix(P.yellow, P.text, 0.3).lerp(P.peach, 0.12).lerp(P.o0, 0.2 + dark), rough: 0.92, bump: 0.05 }); live.flood.push([m, glow]); return m; };
  const BO = brick(0.06, 0.2), BI = brick(0, 0.55), BC = brick(0.02, 0.5);              // outside, in the sheds, in the concourse
  const stone = boxMat({ map: tex('ashlar'), tile: [3, 3], color: mix(P.text, P.rose, 0.35).lerp(P.o2, 0.3), rough: 0.85 }); live.flood.push([stone, 0.42]);
  const slate = boxMat({ map: tex('spx_slate'), tile: [2.4, 2.4], color: mix(P.s2, P.blue, 0.18), rough: 0.7 });
  const steel = boxMat({ color: mix(P.o0, P.blue, 0.14), rough: 0.5, metal: 0.3, bump: 0 }); live.flood.push([steel, 0.4]);
  const board = boxMat({ color: mix(P.text, P.o2, 0.35), rough: 0.85, bump: 0, side: THREE.DoubleSide }); live.flood.push([board, 0.42]);
  const darkM = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.s0, 0.6), roughness: 0.5, metalness: 0.4 });
  const white = boxMat({ color: mix(P.text, P.o2, 0.08), rough: 0.45, bump: 0 }); live.flood.push([white, 0.5]);
  const lampM = new THREE.MeshStandardMaterial({ color: P.text, emissive: mix(P.text, P.yellow, 0.2), emissiveIntensity: 0, roughness: 0.3 }); live.lampMats.push(lampM);
  const navy = (w, h, items, k = 0.9) => { const m = signMat(w, h, hex(mix(P.blue, P.crust, 0.68)), items, k); live.dayGlow.push([m, 0.35]); return m; };
  live.dayFlood.push([BI, 0.3], [BC, 0.3], [board, 0.3], [white, 0.32], [steel, 0.16]); const TX = hex(P.text);

  // ---- the two sheds: semicircular iron ribs every 6.1 m on stone corbels, boarding below, glass above, a louvred ridge
  const RY = 6.1, NR = 41, T0 = 9.5, T1 = 260, cx = [-25.8, 7.8], HW = 16.6;
  { const band = new THREE.Shape(), N = 40, at = (a, rx, ry) => [Math.cos(a) * rx, 5.5 + Math.sin(a) * ry];
    for (let i = 0; i <= N; i++) { const [x, y] = at(i / N * Math.PI, 16.35, 16.05); i ? band.lineTo(x, y) : band.moveTo(x, y); }
    for (let i = N; i >= 0; i--) { const [x, y] = at(i / N * Math.PI, 15.85, 15.3); band.lineTo(x, y); }
    const rb = new Build(), e = new THREE.ExtrudeGeometry(band, { depth: 0.12, bevelEnabled: false }); rb.add(steel, e, 0, 0, -0.06);
    const flange = (rx, ry) => { const p = []; for (let i = 0; i < N; i++) { const [x0, y0] = at(i / N * Math.PI, rx, ry), [x1, y1] = at((i + 1) / N * Math.PI, rx, ry); p.push(x0, y0, 0.2, x1, y1, 0.2, x1, y1, -0.2, x0, y0, 0.2, x1, y1, -0.2, x0, y0, -0.2); } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.computeVertexNormals(); return q; };
    steel.side = THREE.DoubleSide; rb.add(steel, flange(15.85, 15.3)); rb.add(steel, flange(16.35, 16.05));
    for (const s of [-1, 1]) {   // the straight strut to the wall's head and the ring between
      strut(rb, steel, V3(s * 16.3, 7.0, 0), V3(s * 16.3, 13.0, 0), 0.13); strut(rb, steel, V3(s * 16.3, 13.0, 0), V3(s * 12.0, 16.9, 0), 0.16);
      const r = new THREE.TorusGeometry(0.55, 0.1, 6, 18); rb.add(steel, r, s * 15.25, 11.6, 0); rb.box(stone, 0.9, 0.9, 0.9, s * 16.1, 4.7, 0);
    }
    const M4 = new THREE.Matrix4();
    for (const [mat, list] of rb.by) { const im = new THREE.InstancedMesh(mergeGeometries(list), mat, NR * 2); let k = 0; for (const c of cx) for (let i = 0; i < NR; i++) im.setMatrixAt(k++, M4.makeTranslation(c, 0, -(T0 + 3 + i * RY))); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); g.add(im); }
    // the glazing: a picture of bars, clear between them; seen from outside it mirrors the sky
    const bars = canvasTex(256, 256, (q, w, h) => { q.clearRect(0, 0, w, h); q.fillStyle = `rgba(${mix(P.sky, P.o0, 0.55).toArray().map((v) => Math.pow(v, 1 / 2.2) * 255 | 0).join(',')},0.26)`; q.fillRect(0, 0, w, h); q.fillStyle = hex(mix(P.s1, P.blue, 0.2)); for (let i = 0; i < 4; i++) q.fillRect(i * 64, 0, i ? 5 : 11, h); for (let j = 0; j < 4; j++) q.fillRect(0, j * 64, w, 5); });
    bars.wrapS = bars.wrapT = THREE.RepeatWrapping;
    const glaze = KXS.glaze = new THREE.MeshStandardMaterial({ map: bars, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.12, metalness: 0.3 });
    const loft = (mat, prof, uvS, bd) => { const p = [], u = []; let v = 0; for (let i = 0; i + 1 < prof.length; i++) { const [x0, y0] = prof[i], [x1, y1] = prof[i + 1], L = Math.hypot(x1 - x0, y1 - y0); p.push(x0, y0, -T0, x1, y1, -T1, x1, y1, -T0, x0, y0, -T0, x0, y0, -T1, x1, y1, -T1); const a = T0 / uvS, c = T1 / uvS, d = v / uvS, e2 = (v + L) / uvS; u.push(a, d, c, e2, a, e2, a, d, c, d, c, e2); v += L; } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); q.computeVertexNormals(); return bd.add(mat, q, 0, 0, 0); };
    const out = (a) => [Math.cos(a * Math.PI / 180) * 16.9, 5.5 + Math.sin(a * Math.PI / 180) * 16.25];
    for (const c of cx) for (const s of [-1, 1]) {
      const sh = (pr) => pr.map(([x, y]) => [c + s * x, y]);
      loft(board, sh([[16.75, 13.05], [14.4, 15.2], out(45)]), 3, b); loft(slate, sh([[16.75, 13.15], [14.4, 15.3], [out(45)[0], out(45)[1] + 0.1]]), 3, b);
      loft(glaze, sh([45, 53, 61, 69, 77, 80].map(out)), 8.13, n);
      loft(steel, sh([out(80), [2.9, 22.3], [2.9, 22.5], [0, 23.1]]), 3, b);
      for (const a of [45, 56, 67, 80]) { const [x, y] = out(a); b.box(steel, 0.16, 0.3, T1 - T0, c + s * x * 0.985, y - 0.42, -(T0 + T1) / 2); }
      for (const [x, y] of [[15.6, 14.0], [13.5, 15.7]]) b.box(steel, 0.12, 0.2, T1 - T0, c + s * x, y - 0.25, -(T0 + T1) / 2);
      for (let i = 0; i < 20; i++) { const z = -(T0 + 6 + i * 12.2); n.cyl(steel, 0.03, 0.03, 2.4, c + s * 7.6, 17.4, z, 5); n.cyl(lampM, 0.42, 0.24, 0.36, c + s * 7.6, 17.1, z, 12); }
      // photovoltaic strips beside the ridge, seen only from above
      loft(new THREE.MeshStandardMaterial({ color: mix(P.blue, P.crust, 0.72), roughness: 0.25, metalness: 0.5 }), sh([[out(79)[0], out(79)[1] + 0.12], [out(69)[0], out(69)[1] + 0.12]]).reverse(), 3, b);
    }
  }
  // ---- the arcade between the sheds, and the two outer walls
  const bays = rowsOf(NR, (i) => T0 + 3 + (i + 0.5) * RY).filter((t) => t < T1 - 4);
  { const low = [], up = [];
    for (let i = 0; i + 1 < bays.length; i += 2) low.push(segP(bays[i] + RY / 2, 9.2, 0.02, 2.3, 4.3));
    bays.forEach((t, i) => { up.push(roundP(t, 4.2, 6.4, 11.4)); if (t < 128 && i % 3) b.box(BI, 0.3, 5.2, 4.4, -9, 6.3, -t); });
    wallS(b, BI, [[T0, 0], [T1, 0], [T1, 13.3], [T0, 13.3]], [...low, ...up], -9.5, 1.0);
    b.box(stone, 1.3, 0.35, T1 - T0, -9, 5.35, -(T0 + T1) / 2); b.box(stone, 1.25, 0.25, T1 - T0, -9, 13.25, -(T0 + T1) / 2);
    // east: a row of arches with windows into the Eastern Range; platform 0 lies behind it
    wallS(b, BI, [[T0, 0], [T1, 0], [T1, 16.4], [T0, 16.4]], [...bays.filter((_, i) => i % 4 === 1).map((t) => segP(t, 4.6, 0.02, 2.6, 3.7))], 24.2, 0.6);
    bays.forEach((t, i) => { const s = archS(3.6, 5.2), q = new THREE.ShapeGeometry(s, 10); const uv = q.attributes.uv, p = q.attributes.position; for (let k = 0; k < p.count; k++) uv.setXY(k, p.getX(k) / 3.6 + 0.5, p.getY(k) / 5.2); q.rotateY(-Math.PI / 2); b.add(sashes[i * 5 % 4], q, 24.17, 6.3, -t); });
    b.box(stone, 0.25, 0.35, T1 - T0, 24.1, 5.35, -(T0 + T1) / 2);
    // west: the back of the Western Range, with the way through from the concourse (t 31–43) and the footbridge's door
    wallS(b, BI, [[T0, 0], [T1, 0], [T1, 20.6], [T0, 20.6]], [rectP(31, 43, 0.02, 4.3), rectP(135.8, 141.2, 4.7, 9.2)], -42.7, 0.7);
    bays.forEach((t, i) => { if (!(t > 133 && t < 144)) panel(b, sashes[(i * 3 + 1) % 4], 1.5, 2.6, -41.97, 6.9, -t, Math.PI / 2); if ((t < 29 || t > 45) && i % 3 !== 2) { strip2(n, shopM, 4.2, 3.2, 8, -41.96, 0.05, -t, Math.PI / 2); b.box(darkM, 0.15, 0.5, 4.5, -41.95, 3.3, -t); } });
    for (const [a, c] of [[T0, 135.8], [141.2, T1]]) b.box(stone, 0.25, 0.35, c - a, -41.9, 5.35, -(a + c) / 2);
  }
  // ---- the south front: four stepped brick orders round two great lunettes, three arches below each, stone bands
  const Lun = (c, r) => { const p = new THREE.Path(); p.moveTo(c - r, 7); p.absarc(c, 7, r, Math.PI, 0, true); p.closePath(); return p; };
  const groundA = cx.flatMap((c) => [-7.9, 0, 7.9].map((d) => c + d));
  for (let i = 0; i < 4; i++) wallT(b, i === 3 ? BI : BO, [[-42.6, 0], [24.8, 0], [24.8, 22.6], [-42.6, 22.6]], [...cx.map((c) => Lun(c, 12.3 - i * 0.5)), ...groundA.map((c) => segP(c, 6.3, 0.02, 3.7, 5.4))], -7 - i * 0.55, 0.55);
  for (const z of [-6.9, -9.3]) { b.box(stone, 67.4, 0.5, 0.35, -8.9, 6.45, z); b.box(stone, 67.6, 0.45, 0.5, -8.9, 22.4, z); }
  { const gl = new THREE.MeshStandardMaterial({ color: mix(P.s1, P.sky, 0.3), roughness: 0.08, metalness: 0.5, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }); KXS.glass = gl;
    const lunette = (c, z) => { const s = new THREE.Shape(); s.absarc(0, 0, 10.8, 0, Math.PI, false); s.closePath(); n.add(gl, new THREE.ShapeGeometry(s, 36), c, 7, z);
      for (let x = -10.4; x < 10.6; x += 0.8) { const k = Math.abs(x) < 10.7 ? Math.sqrt(116.6 - x * x) : 0; if (k > 0.3) b.box(darkM, 0.06, k, 0.08, c + x, 7, z); }
      for (const x of [-7.8, -3.9, 0, 3.9, 7.8]) b.box(darkM, 0.32, Math.sqrt(116.6 - x * x), 0.36, c + x, 7, z);
      for (let y = 1.24, i = 1; y < 10.5; y += 1.24, i++) { const k = Math.sqrt(116.6 - y * y); b.box(darkM, 2 * k, i % 3 ? 0.07 : 0.24, i % 3 ? 0.08 : 0.32, c, 7 + y, z); } };
    for (const c of cx) { lunette(c, -8.9); lunette(c, -T1 - 0.3); }
    for (const c of groundA) { const w = new THREE.Shape(); w.moveTo(-3.1, 0); w.lineTo(3.1, 0); w.lineTo(3.1, 3.7); w.lineTo(0, 5.3); w.lineTo(-3.1, 3.7); w.closePath(); n.add(gl, new THREE.ShapeGeometry(w), c, 0, -8.6); for (const x of [-3.1, -1.05, 1.05, 3.1]) b.box(darkM, 0.12, 3.9, 0.15, c + x, 0, -8.6); b.box(darkM, 6.2, 0.35, 0.3, c, 2.9, -8.6); }
    // the north gables: open for the trains, glazed above
    const G = [[-42.6, 13], [-42, 0], [24.6, 0], [24.6, 16.4]]; void G;
    for (const c of cx) { const o = [[-16.9, 0], [16.9, 0], [16.9, 13.2], [12, 17], [7.2, 20.3], [2.9, 22.5], [0, 23.1], [-2.9, 22.5], [-7.2, 20.3], [-12, 17], [-16.9, 13.2]].map(([x, y]) => [c + x, y]); wallT(b, BI, o, [Lun(c, 10.8), rectP(c - 16.2, c + 16.2, 0.02, 6.2)], -T1, 0.6); }
  }
  // the flanking towers and the clock tower
  for (const x of [-40.3, 22.6]) { b.box(BO, 4.6, 23.1, 5.6, x, 0, -8.6); b.box(stone, 5.2, 0.6, 6.2, x, 23, -8.6); b.box(BO, 3.2, 0.9, 4, x, 23.6, -8.6); b.box(stone, 5, 0.5, 6, x, 6.45, -8.6); panel(b, M.dark, 0.5, 4, x, 10.5, -5.78); b.cyl(darkM, 0.09, 0.05, 7, x, 24.5, -8.6, 6); }
  { const X = -9, Zc = -8.6; b.box(BO, 7.7, 22.9, 6.8, X, 0, Zc); b.box(stone, 8.2, 0.6, 7.3, X, 22.7, Zc); b.box(stone, 8.1, 0.5, 7.2, X, 6.45, Zc);
    for (const [dx, y, h] of [[-2.1, 9, 4.6], [2.1, 9, 4.6], [0, 15, 2.2]]) { const q = new THREE.ShapeGeometry(archS(0.62, h), 8); b.add(M.dark, q, X + dx, y, Zc + 3.43); b.box(stone, 1.0, 0.25, 0.2, X + dx, y - 0.25, Zc + 3.4); }
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) { b.box(stone, 1.5, 0.9, 1.5, X + dx * 2.75, 23.3, Zc + dz * 2.75); b.box(stone, 0.9, 0.7, 0.9, X + dx * 2.6, 24.2, Zc + dz * 2.6); }
    b.box(BO, 4.7, 7.3, 4.7, X, 23.2, Zc); b.box(stone, 5.1, 0.4, 5.1, X, 24.3, Zc); b.box(stone, 5.2, 0.45, 5.2, X, 29.9, Zc);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a); for (let k = -2.5; k < 2.6; k += 1) b.box(stone, 0.42, 0.55, 0.9, X + k * c + 2.75 * s, 30.2, Zc - k * s + 2.75 * c, a); }
    b.box(stone, 7, 0.4, 7, X, 30.7, Zc); pyramidRoof(b, slate, X, 31.1, Zc, 7.2, 7.2, 2.0);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; strut(b, M.iron, V3(X + Math.cos(a) * 1.0, 32.3, Zc + Math.sin(a) * 1.0), V3(X, 34.4, Zc), 0.06); const t = new THREE.TorusGeometry(0.32, 0.05, 5, 14); t.rotateY(a); b.add(M.iron, t, X + Math.cos(a) * 0.45, 33, Zc + Math.sin(a) * 0.45); }
    b.cyl(M.iron, 0.09, 0.04, 4.6, X, 32.6, Zc, 6); b.box(M.gold, 1.5, 0.06, 0.06, X, 34.9, Zc); b.box(M.gold, 0.06, 0.06, 1.5, X, 34.9, Zc); b.box(M.gold, 1.7, 0.1, 0.05, X, 36.6, Zc, 0.7); { const c = new THREE.ConeGeometry(0.2, 0.55, 4); c.rotateZ(-Math.PI / 2); b.add(M.gold, c, X + 0.85 * Math.cos(0.7), 36.65, Zc - 0.85 * Math.sin(0.7)); }
    const dial = railDial('#f4efe2', '#1b1b26');
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, r = new THREE.RingGeometry(1.42, 1.72, 40); r.rotateY(a); b.add(stone, r, X + Math.sin(a) * 2.39, 27.4, Zc + Math.cos(a) * 2.39); railClock(g, dial, 1.42, X + Math.sin(a) * 2.38, 27.4, Zc + Math.cos(a) * 2.38, a); }
  }
  // amber light from the string course into the arches, after dark
  { const am = lit(mix(P.peach, P.yellow, 0.35), 1.3); for (const c of cx) for (let i = 0; i < 24; i++) { const a = (i + 0.5) / 24 * Math.PI; const q = new THREE.BoxGeometry(1.0, 0.07, 0.12); q.rotateZ(a + Math.PI / 2); n.add(am, q, c + Math.cos(a) * 11.85, 7 + Math.sin(a) * 11.85, -7.5); } n.box(am, 66, 0.08, 0.1, -8.9, 6.98, -6.66); for (const [dx, dz] of [[0, 2.7], [0, -2.7], [2.7, 0], [-2.7, 0]]) n.box(am, dx ? 0.1 : 4.6, 0.08, dx ? 4.6 : 0.1, -9 + dx, 24.75, -8.6 + dz); }
  // the low steel canopy of 2013 and its lettering
  b.box(darkM, 66, 0.4, 8.5, -8.9, 4.75, -2.7); for (const c of [...groundA.map((x) => x - 3.95), 19.8]) b.box(darkM, 0.4, 4.75, 0.4, c, 0, 0.6);
  panel(n, navy(1024, 64, [["King's Cross Station", 0.5, '600 44px Helvetica, Arial, sans-serif', TX]]), 16, 1, -9, 4.45, 1.62);
  for (const x of rowsOf(16, (i) => -40 + i * 4.1)) n.box(lampM, 0.5, 0.04, 0.5, x, 4.71, -2.5);
  // King's Cross Square: light masts, stone benches lit from below
  for (const [x, z] of [[-46, 30], [-24, 40], [2, 40], [22, 30]]) { b.cyl(M.steel, 0.24, 0.16, 20, x, 0, z, 10); n.cyl(lampM, 0.2, 0.17, 6.4, x, 13, z, 10); }
  { const gl = lit(mix(P.text, P.yellow, 0.3), 0.9); for (const [x, z, w] of [[-36, 18, 14], [-14, 22, 18], [10, 18, 14]]) { b.box(stone, w, 0.42, 1.6, x, 0.08, z); n.box(gl, w - 0.3, 0.06, 1.66, x, 0.03, z); } }

  // ---- the Eastern Range over platform 0: three storeys, the old cab arch in its south front
  { const X0 = 24.8, X1 = 36.4, H = 16.4, ta = 12.9, tb2 = 257.4;
    wallS(b, BO, [[ta, 0], [tb2, 0], [tb2, H], [ta, H]], [], X1 - 0.6, 0.6); b.box(board, X1 - X0, 0.4, tb2 - ta, (X0 + X1) / 2, 5.6, -(ta + tb2) / 2);
    for (let t = ta + 3; t < tb2 - 2; t += 4.4) { const i = Math.round(t); for (const [y, h] of [[6.6, 2.7], [10.2, 2.4], [13.2, 1.8]]) { panel(b, sashes[(i * 7 + y * 3 | 0) % 4], 1.45, h, X1 + 0.03, y, -t, Math.PI / 2); b.box(stone, 0.2, 0.2, 1.9, X1 + 0.05, y - 0.2, -t); } const q = new THREE.ShapeGeometry(archS(2.8, 4.4), 10); q.rotateY(Math.PI / 2); b.add(M.dark, q, X1 + 0.03, 0, -t); }
    for (const y of [5.7, 12.7, H - 0.4]) b.box(stone, 0.4, 0.4, tb2 - ta, X1 + 0.05, y, -(ta + tb2) / 2);
    ridgeZ(b, slate, -tb2, -ta, X1 - X0 + 0.6, H, 3.0, (X0 + X1) / 2); for (let t = 30; t < 250; t += 27) b.box(BO, 1.1, 3.4, 2.6, (X0 + X1) / 2 + 2, H + 1.4, -t);
    const arch = new THREE.Path(); arch.moveTo(30.6 - 4.1, 0.02); arch.lineTo(26.5, 4.6); arch.absarc(30.6, 4.6, 4.1, Math.PI, 0, true); arch.lineTo(34.7, 0.02); arch.closePath();
    wallT(b, BO, [[X0, 0], [X1, 0], [X1, H], [X0, H]], [arch], -ta + 0.6, 0.8); n.add(shopM, (() => { const q = new THREE.PlaneGeometry(8.2, 4.4); return q; })(), 30.6, 2.25, -ta - 0.6);
    { const f = new THREE.Shape(); f.absarc(0, 0, 4.1, 0, Math.PI, false); f.closePath(); b.add(darkM, new THREE.ShapeGeometry(f, 20), 30.6, 4.6, -ta - 0.1); for (let i = 1; i < 12; i++) { const a = i / 12 * Math.PI; strut(b, stone, V3(30.6 + Math.cos(a) * 0.8, 4.6 + Math.sin(a) * 0.8, -ta), V3(30.6 + Math.cos(a) * 4.05, 4.6 + Math.sin(a) * 4.05, -ta), 0.05); } }
    for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI, q = new THREE.BoxGeometry(1.5, 0.95, 0.5); q.rotateZ(a); b.add(i % 2 ? stone : BO, q, 30.6 + Math.cos(a) * 4.9, 4.6 + Math.sin(a) * 4.9, -ta + 0.75); }
    b.box(stone, X1 - X0 + 0.8, 0.7, 1.4, 30.6, 11.4, -ta + 0.6); for (const x of [27, 30.6, 34.2]) { panel(b, sashes[1], 2.5, 2, x, 13, -ta + 0.63); b.box(stone, 2.9, 0.2, 0.3, x, 12.85, -ta + 0.7); }
    b.box(stone, X1 - X0 + 0.8, 0.5, 1.2, 30.6, H - 0.2, -ta + 0.6);
  }

  // ---- the Western Range between the sheds and the concourse, its front the concourse's back wall
  const WX = -55, TA = 14, TB = 199, AX = -58.8, AT = 78.6;   // AX, AT: the roof's axis
  { const holes = [rectP(31, 43, 0.02, 4.3), rectP(135.8, 141.2, 4.7, 9.2)];
    wallS(b, BC, [[TA, 0], [TB, 0], [TB, 20.6], [TA, 20.6]], holes, WX, 0.6);
    for (const [t, s] of [[TA, 1], [TB, -1]]) { const z = -t; b.box(BO, 12.6, 20.6, 0.6, -48.7, 0, z - s * 0.3); for (const x of [-52, -48.5, -45]) for (const y of [2, 7.4, 12, 16.4]) panel(b, sashes[(x * -2 + y | 0) % 4], 1.5, 2.7, x, y, z + s * 0.02, s > 0 ? 0 : Math.PI); }
    b.box(stone, 0.7, 0.6, TB - TA, WX - 0.15, 20.3, -(TA + TB) / 2); for (const [a, c] of [[TA, 135.8], [141.2, TB]]) b.box(stone, 0.4, 0.4, c - a, WX - 0.1, 5.9, -(a + c) / 2);
    ridgeZ(b, slate, -TB, -TA, 13.6, 20.8, 3.4, -48.7); for (let t = 26; t < TB; t += 21) { b.box(BO, 1.4, 5, 3, -48.7, 21.5, -t); for (const d of [-0.9, 0, 0.9]) b.cyl(M.plain, 0.22, 0.18, 0.9, -48.7, 26.5, -t + d, 8); }
    // the two passages: walls, ceilings, floors
    b.box(BI, 12.4, 4.4, 0.4, -48.6, 0, -30.8); b.box(BI, 12.4, 4.4, 0.4, -48.6, 0, -43.2); b.box(white, 12.4, 0.2, 12.6, -48.6, 4.3, -37);
    for (const x of [-52, -48.6, -45]) for (const z of [-34, -37, -40]) n.box(lampM, 0.5, 0.05, 0.5, x, 4.26, z);
    b.box(white, 12.4, 4.6, 0.3, -48.6, 4.6, -135.7); b.box(white, 12.4, 4.6, 0.3, -48.6, 4.6, -141.3); b.box(white, 12.4, 0.2, 5.8, -48.6, 9.15, -138.5); b.box(steel, 13.2, 0.3, 5.6, -48.6, 4.45, -138.5);
    for (const x of [-52, -48.6, -45]) n.box(lampM, 0.4, 0.05, 2.4, x, 9.1, -138.5);
    // windows: three storeys, the central block (the booking hall) with pediments and taller lights
    const C0 = AT - 16.2, C1 = AT + 16.2, F = WX - 0.03, W = -Math.PI / 2;
    const surround = (t, y, w, h, x = F) => { b.box(stone, 0.3, 0.22, w + 0.7, x - 0.05, y - 0.22, -t); b.box(stone, 0.22, 0.3, w + 0.6, x, y + h, -t); };
    for (let t = TA + 2.4; t < TB - 1; t += 3.1) { if (t > C0 - 1.6 && t < C1 + 1.6) continue; const i = Math.round(t * 1.7);
      for (const [y, h, k] of [[6.9, 3.2, 0], [11.6, 2.8, 1], [16.2, 2.3, 2]]) { if (t > 134 && t < 143 && !k) continue; panel(b, sashes[(i * 3 + k * 5) % 4], 1.5, h, F, y, -t, W); surround(t, y, 1.5, h); } }
    b.box(BC, 2.0, 21.4, C1 - C0, WX - 1.0, 0, -AT); b.box(stone, 2.5, 0.5, C1 - C0 + 0.4, WX - 1.0, 21.2, -AT); b.box(stone, 2.3, 0.4, C1 - C0 + 0.3, WX - 1.05, 5.9, -AT);
    for (const t of [C0 + 1.05, C1 - 1.05]) for (let y = 0; y < 5.8; y += 0.72) b.box(stone, 0.2, 0.6, 2.1, WX - 2.05, y, -t);
    for (let i = -2; i <= 2; i++) { const t = AT + i * 5.42, x = WX - 2.03; panel(b, sashes[i & 1 ? 1 : 3], 2.2, 3.9, x, 7.6, -t, W); surround(t, 7.6, 2.2, 3.9, x); for (const d of [-1.5, 1.5]) b.cyl(stone, 0.16, 0.14, 4.2, x - 0.22, 7.5, -t + d, 8); { const q = new THREE.ShapeGeometry(archS(2.2, 1.4), 10); q.rotateY(W); b.add(stone, q, x - 0.12, 11.8, -t); }
      panel(b, sashes[(i + 5) % 4], 2.6, 3.6, x, 15.4, -t, W); surround(t, 15.4, 2.6, 3.6, x); const q = new THREE.ShapeGeometry(archS(3.4, 4.9), 10); q.rotateY(W); n.add(i ? shopM : darkM, q, x, 0, -t); { const u = q.attributes.uv, p = q.attributes.position; for (let k = 0; k < p.count; k++) u.setXY(k, 0.24 + p.getZ(k) + t > 0 ? 0.24 + (p.getZ(k) + t) / 7 : 0.24 + (p.getZ(k) + t) / 7, p.getY(k) / 4.9); } }
    panel(n, navy(512, 64, [['Tickets', 0.5, '600 44px Helvetica, Arial, sans-serif', TX]]), 4, 0.5, WX - 2.1, 5.2, -AT, W);
    for (const [a, c] of [[TA + 1, 29], [46, 61], [97, 133]]) { strip2(n, shopM, c - a, 3.3, 8, F - 0.02, 0.05, -(a + c) / 2, W); b.box(darkM, 0.25, 0.7, c - a, F - 0.1, 3.35, -(a + c) / 2); for (let t = a; t <= c + 0.1; t += (c - a) / Math.round((c - a) / 5)) b.box(BC, 0.35, 5.6, 0.9, F - 0.12, 0, -t); }
    // gates to platforms 1–8 (0 behind them), signs in the station's dark blue
    panel(n, navy(1024, 80, [['Platforms 0 – 8', 0.5, '600 54px Helvetica, Arial, sans-serif', TX]]), 11.6, 0.9, WX - 0.12, 3.4, -37, W);
    for (let t = 31.8; t < 43; t += 0.95) { b.box(M.steel, 1.7, 1.0, 0.28, WX + 1.6, 0, -t); b.box(white, 0.35, 0.95, 0.05, WX + 1.6, 0.15, -t - 0.3); }
  }

  // ---- the western concourse: a half dome of steel tubes, 138 m across, poured down into a funnel before the old booking hall
  const PROF = [[16.1, 18], [22.2, 17.9], [28.3, 17.1], [34.4, 16], [40.6, 14.2], [46.6, 11.8], [51.2, 9.8], [57.2, 7], [62.4, 6], [65.7, 6.1], [69, 6.7]];
  const prof = (r) => { if (r <= 16.1) return 18; for (let i = 0; i + 1 < PROF.length; i++) if (r <= PROF[i + 1][0]) { const [a, y] = PROF[i], [c, z] = PROF[i + 1], u = (r - a) / (c - a), sl = (k) => { const p = PROF[Math.max(0, k - 1)], q = PROF[Math.min(PROF.length - 1, k + 1)]; return (q[1] - p[1]) / (q[0] - p[0]) * (c - a); }; return (2 * u ** 3 - 3 * u * u + 1) * y + (u ** 3 - 2 * u * u + u) * sl(i) + (3 * u * u - 2 * u ** 3) * z + (u ** 3 - u * u) * sl(i + 1); } return 6.7; };
  const CUT = WX - 2.6 - AX;                       // the straight edge along the Western Range: x − AX = CUT (> 0: past the axis)
  // u −1 (south) … 1 (north) round the half circle; the lip stops short behind the Great Northern Hotel
  const thMax = (r) => Math.acos(Math.max(-1, Math.min(1, -CUT / r))), hotelTh = 0.52;
  const pol = (r, th, y) => V3(AX - Math.cos(th) * r, y, -(AT + Math.sin(th) * r));
  const RI = []; for (let i = 0, r = 16.1; i <= 15; i++) { RI.push(r); r *= Math.pow(69 / 16.1, 1 / 15); } RI[15] = 69;
  const rAt = (r, th) => { if (th > -hotelTh || r <= 61.5) return r; return 61.5 + (r - 61.5) * 0.02; };
  const NA = 64;
  { const nodes = RI.map((r, i) => rowsOf(NA + 1, (j) => { const th = Math.max(-1, Math.min(1, ((j + (i % 2 ? 0.5 : 0)) / NA) * 2 - 1)) * thMax(r), q = rAt(r, th); return pol(q, th, prof(q)); }));
    for (let i = 0; i < RI.length; i++) for (let j = 0; j <= NA; j++) {
      const A = nodes[i][j], th = 0.055 + 0.055 * i / 15; if (j < NA) strut(b, white, A, nodes[i][j + 1], th * 0.8, th * 0.8, 5);
      if (i + 1 < RI.length) for (const k of i % 2 ? [0, 1] : [-1, 0]) { const B = nodes[i + 1][j + k]; if (B && A.distanceTo(B) < 9) strut(b, white, A, B, th * 1.35, th * 1.35, 5); }
    }
    // the skin: closed panels (white, silver outside), glass at the lip and in the skylight over the funnel
    const skin = (r0, r1, dy, uvR) => { const p = [], u = [], nr = Math.max(1, Math.round((r1 - r0) / 2.6)), na = 96; const P3 = (i, j) => { const r = r0 + (r1 - r0) * i / nr, th = (j / na * 2 - 1) * thMax(r), q = rAt(r, th); return [...pol(q, th, prof(q) + dy).toArray(), j / na * uvR, (r - 16) / 53]; }; for (let i = 0; i < nr; i++) for (let j = 0; j < na; j++) { const A = P3(i, j), B = P3(i, j + 1), C = P3(i + 1, j + 1), D = P3(i + 1, j); for (const v of [A, D, C, A, C, B]) { p.push(v[0], v[1], v[2]); u.push(v[3], v[4]); } } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); q.computeVertexNormals(); return q; };
    const silver = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.35, metalness: 0.45, map: canvasTex(512, 512, (q, w, h) => { q.fillStyle = hex(mix(P.o2, P.text, 0.6)); q.fillRect(0, 0, w, h); for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { q.fillStyle = `rgba(${(i * 7 + j * 13) % 5 < 2 ? '30,30,50' : '255,255,255'},${0.05 + ((i * 11 + j * 5) % 7) * 0.012})`; q.beginPath(); q.moveTo(i * 32 + 16, j * 32); q.lineTo(i * 32 + 32, j * 32 + 16); q.lineTo(i * 32 + 16, j * 32 + 32); q.lineTo(i * 32, j * 32 + 16); q.fill(); } q.strokeStyle = 'rgba(40,40,60,0.35)'; for (let i = -16; i < 32; i++) { q.beginPath(); q.moveTo(i * 32, 0); q.lineTo(i * 32 + 512, 512); q.moveTo(i * 32 + 512, 0); q.lineTo(i * 32, 512); q.stroke(); } q.fillStyle = hex(mix(P.crust, P.blue, 0.2)); q.beginPath(); q.moveTo(256, 232); q.lineTo(288, 264); q.lineTo(256, 296); q.lineTo(224, 264); q.fill(); }) });
    silver.map.wrapS = THREE.RepeatWrapping;
    const glowT = canvasTex(8, 256, (q, w, h) => { const k = q.createLinearGradient(0, h, 0, 0); k.addColorStop(0, hex(mix(P.text, P.lav, 0.35))); k.addColorStop(0.25, hex(mix(P.mauve, P.lav, 0.5))); k.addColorStop(0.6, hex(mix(P.mauve, P.blue, 0.55))); k.addColorStop(1, hex(mix(P.blue, P.lav, 0.4))); q.fillStyle = k; q.fillRect(0, 0, w, h); });
    const inner = new THREE.MeshStandardMaterial({ color: mix(P.text, P.o2, 0.05), roughness: 0.8, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: glowT, emissiveIntensity: 0 }); inner.userData.k = 0.55; live.windowMats.push(inner); live.dayGlow.push([inner, 0.3]);
    b.add(silver, skin(22, 57.5, 0.62, 10)); n.add(inner, skin(22, 57.5, 0.34, 1));
    const cg = KXS.cg = new THREE.MeshStandardMaterial({ color: mix(P.teal, P.text, 0.55), roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
    n.add(cg, skin(57.5, 69, 0.4, 1)); n.add(cg, skin(1, 22, 0.55, 1));
    // the glazed edge along the old front: a mullion every 1.5 m from the ledge to the shell, long diagonals
    const X = AX + CUT, top = (d) => prof(Math.max(16.1, Math.hypot(d, CUT)));
    for (const s of [-1, 1]) for (let d = 17; d < 57; d += 1.5) { const y = top(d); if (y > 6.6) { strut(b, white, V3(X, 6.2, -(AT + s * d)), V3(X, y, -(AT + s * d)), 0.05, 0.05, 4); if (Math.round((d - 17) / 1.5) % 4 === 0 && top(d + 6) > 7) strut(b, white, V3(X, 6.2, -(AT + s * d)), V3(X, top(d + 6), -(AT + s * (d + 6))), 0.09); } }
    // the funnel: five feet in a half ring; the tubes part and cross on their way up and spread into the shell
    const FR = [[3, 0], [3.7, 4.9], [4.5, 7.8], [5.6, 10.5], [7, 13.1], [9.2, 15.4], [12, 17], [16.1, 18]], HW2 = Math.PI / 2 + 0.12, cnt = [4, 3, 4, 3, 8, 16, 32, 64];
    const fn = FR.map(([r, y], i) => rowsOf(cnt[i] + 1, (j) => pol(r, ((i < 4 && i % 2 ? (j + 0.5) / 4 : j / cnt[i]) * 2 - 1) * HW2, y)));
    for (let i = 0; i + 1 < FR.length; i++) fn[i].forEach((A, j) => { const to = i === 3 ? [2 * j, 2 * j + 1, 2 * j + 2] : i > 3 ? [2 * j - 1, 2 * j, 2 * j + 1] : i % 2 ? [j, j + 1] : [j - 1, j]; for (const k of to) if (fn[i + 1][k]) strut(b, white, A, fn[i + 1][k], 0.2 - i * 0.017, 0.185 - i * 0.017, 8); });
    for (let i = 4; i < 7; i++) for (let j = 0; j < cnt[i]; j++) strut(b, white, fn[i][j], fn[i][j + 1], 0.07, 0.07, 5);
    // sixteen steel trees carry the ring
    const tree = (r, th, br, w) => { const A = pol(r, th, 0), B = pol(r, th, 4.4); const q = new THREE.CylinderGeometry(w * 0.55, w * 0.62, 4.4, 20); q.scale(1, 1, 0.6); q.computeVertexNormals(); q.translate(0, 2.2, 0); q.rotateY(-th); b.add(white, q, A.x, 0, A.z); for (const [dr, da] of br) { const e = pol(rAt(r + dr, th), th + da, prof(rAt(r + dr, th)) - 0.05); strut(b, white, B, e, 0.24, 0.12, 8); } };
    for (let i = 0; i < 14; i++) tree(52.1, (i - 6.5) * 0.2245, [[-6, -0.05], [-6, 0.05], [5.5, -0.05], [5.5, 0.05]], 0.7);
    for (const s of [-1, 1]) tree(57.3, s * Math.PI / 2, [[-7, -s * 0.05], [4, -s * 0.05]], 0.95);
    // the outer wall under the lip: glass on dark frames, open at the south (from the square) and at the north
    const wallR = 61.4, wg = new THREE.MeshStandardMaterial({ color: mix(P.teal, P.s1, 0.4), roughness: 0.1, metalness: 0.5, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
    for (let a = -1.28; a < 1.12; a += 0.05) { const A = pol(wallR, a, 0), B = pol(wallR, a + 0.05, 0), d = Math.hypot(B.x - A.x, B.z - A.z), ry = Math.atan2(-(B.z - A.z), B.x - A.x), mx_ = (A.x + B.x) / 2, mz = (A.z + B.z) / 2; b.box(darkM, 0.12, 6, 0.2, A.x, 0, A.z, ry); b.box(darkM, d, 0.5, 0.2, mx_, 3.6, mz, ry); b.box(darkM, d, 0.2, 0.2, mx_, 5.85, mz, ry); const q = new THREE.PlaneGeometry(d, 5.9); q.translate(0, 2.95, 0); q.rotateY(ry); n.add(wg, q, mx_, 0, mz); }
    { const A = pol(wallR + 0.3, 0.35, 0); panel(n, navy(1024, 72, [["King's Cross St. Pancras Underground Station", 0.5, '600 40px Helvetica, Arial, sans-serif', TX]]), 15, 1, A.x, 3.4, A.z, -Math.PI / 2 - 0.35); }
    // the mezzanine over the shops: a white rounded nose, a glass rail; shop fronts below and behind
    const ma = -0.72, mb = 0.82, nm = 30, nose = canvasTex(8, 8, (q) => { q.fillStyle = '#fff'; q.fillRect(0, 0, 8, 8); }); void nose;
    const sweep = (mat, pts, bd, per = 0) => { const p = [], u = []; for (let j = 0; j < nm; j++) { const t0 = ma + (mb - ma) * j / nm, t1 = ma + (mb - ma) * (j + 1) / nm; let v = 0; for (let i = 0; i + 1 < pts.length; i++) { const [r0, y0] = pts[i], [r1, y1] = pts[i + 1], A = pol(r0, t0, y0), B = pol(r0, t1, y0), C = pol(r1, t1, y1), D = pol(r1, t0, y1); p.push(...A.toArray(), ...C.toArray(), ...B.toArray(), ...A.toArray(), ...D.toArray(), ...C.toArray()); const a = t0 * r0 / (per || 8), c = t1 * r0 / (per || 8); u.push(a, i, c, i + 1, c, i, a, i, a, i + 1, c, i + 1); v++; } } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); q.computeVertexNormals(); bd.add(mat, q); };
    const wh2 = boxMat({ color: mix(P.text, P.o2, 0.1), rough: 0.4, bump: 0, side: THREE.DoubleSide }); live.flood.push([wh2, 0.5]); live.dayFlood.push([wh2, 0.3]);
    const shop2 = texMat('kx_shops', 0.95, { side: THREE.DoubleSide }); shop2.map.wrapS = THREE.RepeatWrapping; live.dayGlow.push([shop2, 0.3]);
    sweep(wh2, [[60.5, 3.7], [45.6, 3.7], [45.1, 3.85], [44.8, 4.2], [44.85, 4.55], [45.2, 4.75], [60.5, 4.75]], b); sweep(cg, [[45.4, 4.75], [45.4, 5.85]], n); sweep(M.steel, [[45.36, 5.82], [45.36, 5.9], [45.44, 5.9]], b);
    sweep(shop2, [[48.2, 0.05], [48.2, 3.72]], n, 8);
    for (let j = 0; j <= nm; j += 2) { const th = ma + (mb - ma) * j / nm, A = pol(46.2, th, 0); b.cyl(M.steel, 0.16, 0.16, 3.7, A.x, 0, A.z, 10); const L = pol(46.9, th, 3.66); n.box(lampM, 0.35, 0.04, 0.35, L.x, 3.65, L.z); }
    for (const th of [ma - 0.03, mb + 0.03]) { const A = pol(41, th, 0.2), B = pol(47, th, 4.75); for (const d of [-0.012, 0.012]) strut(b, M.steel, pol(41, th + d, 0.2), pol(47, th + d, 4.75), 0.28, 0.28, 6); strut(b, wh2, A, B, 0.5, 0.5, 4); }
    // the way in from the square: a portal between the range and the hotel
    b.box(darkM, 14.4, 0.6, 5, -65.2, 4.7, -13); panel(n, navy(1024, 80, [["King's Cross", 0.5, '600 58px Helvetica, Arial, sans-serif', TX]]), 11, 0.86, -65, 4.6, -10.45);
    for (const x of [-72.2, -58]) b.box(darkM, 0.5, 4.7, 5, x, 0, -13); for (const x of [-70, -66, -62]) n.box(lampM, 0.5, 0.05, 0.5, x, 4.66, -13);
  }
  // the departure board, both sides of the booking hall: the real next trains (RAIL.tt), drawn anew every half minute
  { const W = 2048, H = 176, c = document.createElement('canvas'); c.width = W; c.height = H; const q = c.getContext('2d'), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.MeshBasicMaterial({ map: t });
    for (const s of [-1, 1]) { const z = -(AT + s * 35.8); b.box(wh2x(), 2.0, 0.35, 23, WX - 1.9, 3.35, z); b.box(darkM, 0.5, 2.3, 22.6, WX - 2.1, 3.75, z); panel(n, m, 22, 2.0, WX - 2.37, 3.9, z, -Math.PI / 2); }
    function wh2x() { return white; }
    let key = ''; KXS.tick.push(() => {
      if (!RAIL.tt) return; const lms = RAIL.local, k = Math.floor(lms / 3e4) + ':' + (RAIL.rev || 0); if (k === key) return; key = k;
      q.fillStyle = '#0b0b12'; q.fillRect(0, 0, W, H); const L = RAIL.tt.board(lms, [0], 16), cw = W / 16, OR = hex(mix(P.peach, P.yellow, 0.35)); q.textBaseline = 'alphabetic';
      L.forEach((e, i) => { const x = i * cw + 6, hh = `${String(Math.floor(e.m / 60) % 24).padStart(2, '0')}:${String(Math.floor(e.m) % 60).padStart(2, '0')}`; q.fillStyle = '#1a1a26'; q.fillRect(i * cw + 1, 2, cw - 3, H - 4); q.fillStyle = OR; q.font = '700 27px Consolas, monospace'; q.fillText(hh, x, 30); q.fillStyle = hex(P.yellow); q.textAlign = 'right'; q.fillText(e.plat && e.m - (lms / 6e4 % 1440) < 15 ? String(e.plat) : '', (i + 1) * cw - 8, 30); q.textAlign = 'left'; q.fillStyle = OR; q.font = '600 17px Consolas, monospace';
        const w = e.place.split(' '), ls = ['']; for (const v of w) { if ((ls[ls.length - 1] + ' ' + v).trim().length > 12) ls.push(v); else ls[ls.length - 1] = (ls[ls.length - 1] + ' ' + v).trim(); } ls.slice(0, 3).forEach((v, j) => q.fillText(v, x, 60 + j * 21)); q.font = '500 14px Consolas, monospace'; q.fillStyle = hex(mix(P.peach, P.s2, 0.35)); q.fillText(e.op.replace(' (East Coast)', '').slice(0, 15), x, 134); q.fillStyle = hex(P.green); q.fillText(e.late > 0 ? `+${Math.round(e.late)} min` : 'On time', x, 160); });
      t.needsUpdate = true; });
  }

  // ---- Platform 9¾: the board on the west face of the range, half a trolley with trunks and a birdcage going into the wall
  { const X = WX - 0.04, T = 145.2, W = -Math.PI / 2; KXS.nine = [WX, T];
    const sg = canvasTex(1024, 224, (q, w, h) => { q.fillStyle = '#17171d'; q.beginPath(); q.roundRect(2, 2, w - 4, h - 4, 22); q.fill(); const r = mulberry(934); for (let i = 0; i < 700; i++) { q.fillStyle = `rgba(${120 + r() * 60 | 0},${85 + r() * 40 | 0},${40 + r() * 20 | 0},${r() * 0.5})`; const x = 60 + Math.pow(r(), 0.8) * (r() < 0.6 ? 330 : 860), y = h - 8 - Math.pow(r(), 1.8) * 80; q.fillRect(x, y, 3 + r() * 26, 1.5 + r() * 3.5); } for (let i = 0; i < 40; i++) { q.fillStyle = 'rgba(255,255,255,0.03)'; q.fillRect(0, r() * h, w, 1); } q.fillStyle = '#f3f0e8'; q.textBaseline = 'middle'; q.font = '700 112px Gill Sans, Gill Sans MT, Helvetica, Arial, sans-serif'; q.textAlign = 'left'; q.save(); q.translate(44, h / 2 + 4); q.scale(676 / q.measureText('PLATFORM').width, 1); q.fillText('PLATFORM', 0, 0); q.restore(); q.font = '700 140px Gill Sans, Gill Sans MT, Helvetica, Arial, sans-serif'; q.fillText('9', 742, h / 2 + 4); q.font = '700 70px Gill Sans, Gill Sans MT, Helvetica, Arial, sans-serif'; q.fillText('3', 832, h / 2 - 34); q.fillText('4', 912, h / 2 + 40); q.strokeStyle = '#f3f0e8'; q.lineWidth = 9; q.beginPath(); q.moveTo(862, h / 2 + 62); q.lineTo(918, h / 2 - 60); q.stroke(); q.fillStyle = '#77777f'; for (const [x, y] of [[26, 26], [w - 26, 26], [26, h - 26], [w - 26, h - 26]]) { q.beginPath(); q.arc(x, y, 8, 0, 7); q.fill(); } });
    const sm = new THREE.MeshStandardMaterial({ map: sg, transparent: true, roughness: 0.75, emissive: 0xffffff, emissiveMap: sg, emissiveIntensity: 0 }); sm.userData.k = 0.5; live.windowMats.push(sm); live.dayGlow.push([sm, 0.22]);
    b.box(darkM, 0.05, 0.25, 1.18, X - 0.02, 2.1, -T); panel(n, sm, 1.24, 0.272, X - 0.05, 2.09, -T, W);
    // the wall's newer, paler infill round it
    const inf = boxMat({ map: tex('kx_stock'), tile: [1.35, 1.35], color: mix(P.yellow, P.text, 0.35).lerp(P.peach, 0.12).lerp(P.o0, 0.08), rough: 0.9, bump: 0.06 }); live.flood.push([inf, 0.62]); live.dayFlood.push([inf, 0.42]); panel(b, inf, 4.4, 4.6, X + 0.02, 0, -T, W);
    const fr = new THREE.MeshStandardMaterial({ color: mix(P.mauve, P.crust, 0.55), metalness: 0.5, roughness: 0.4 }), lea = texMat('kx_leather', 0.35, { roughness: 0.55 }), tz = -T + 0.1; live.dayGlow.push([lea, 0.08]);
    const tr = (x, y, z, x2, y2, z2, r = 0.022, m = fr) => strut(b, m, V3(X - x, y, tz + z), V3(X - x2, y2, tz + z2), r, r, 8);
    for (const z of [-0.29, 0.29]) { tr(0, 0.24, z, 0.62, 0.24, z, 0.026); tr(0.62, 0.24, z, 0.78, 1.0, z, 0.024); tr(0.3, 0.24, z, 0.66, 0.44, z); const wh = new THREE.CylinderGeometry(0.115, 0.115, 0.05, 20); wh.rotateX(Math.PI / 2); b.add(darkM, wh, X - 0.52, 0.115, tz + z); }
    tr(0.78, 1.0, -0.29, 0.78, 1.0, 0.29, 0.024, M.steel); tr(0.62, 0.24, -0.29, 0.62, 0.24, 0.29); for (let i = -2; i <= 2; i++) tr(0, 0.26, i * 0.11, 0.62, 0.26, i * 0.11, 0.01, M.steel);
    for (let i = 0; i <= 5; i++) { tr(0.7, 0.74, -0.25 + i * 0.1, 0.72, 0.92, -0.25 + i * 0.1, 0.006, M.steel); tr(0.7, 0.74 + i * 0.036, -0.25, 0.7, 0.74 + i * 0.036, 0.25, 0.006, M.steel); }
    b.box(lea, 0.44, 0.3, 0.74, X - 0.24, 0.29, tz); b.box(lea, 0.4, 0.25, 0.66, X - 0.22, 0.6, tz);
    const cg2 = new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.peach, 0.5).lerp(P.s2, 0.35), metalness: 0.9, roughness: 0.35 }), cy = 0.87;
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, x = 0.2 + Math.cos(a) * 0.16, z = Math.sin(a) * 0.16; tr(x, cy, z, x, cy + 0.36, z, 0.005, cg2); let px = x, py = cy + 0.36, pz = z; for (let k = 1; k <= 4; k++) { const e = k / 4 * Math.PI / 2, qx = 0.2 + Math.cos(a) * 0.16 * Math.cos(e), qy = cy + 0.36 + Math.sin(e) * 0.18, qz = Math.sin(a) * 0.16 * Math.cos(e); tr(px, py, pz, qx, qy, qz, 0.005, cg2); px = qx; py = qy; pz = qz; } }
    for (const y of [cy, cy + 0.18, cy + 0.36]) { const r = new THREE.TorusGeometry(0.16, 0.009, 5, 24); r.rotateX(Math.PI / 2); b.add(cg2, r, X - 0.2, y, tz); } { const r = new THREE.TorusGeometry(0.035, 0.007, 5, 14); b.add(cg2, r, X - 0.2, cy + 0.575, tz); }
    // the queue's black belts, and the shop to the left (north) of it
    for (const [x, t] of [[1.4, 2.0], [3.2, 2.0], [1.4, -1.9], [3.2, -1.9], [5, 0]]) { b.cyl(darkM, 0.17, 0.17, 0.03, X - x, 0, -(T + t), 14); b.cyl(darkM, 0.03, 0.03, 0.98, X - x, 0, -(T + t), 8); }
    for (const [a, c] of [[[1.4, 2], [3.2, 2]], [[1.4, -1.9], [3.2, -1.9]], [[3.2, 2], [5, 0]], [[3.2, -1.9], [5, 0]]]) { const L = Math.hypot(a[0] - c[0], a[1] - c[1]), q = new THREE.BoxGeometry(L, 0.05, 0.01); q.rotateY(Math.atan2(-(-(c[1] - a[1])), -(c[0] - a[0]))); b.add(darkM, q, X - (a[0] + c[0]) / 2, 0.93, -(T + (a[1] + c[1]) / 2)); }
    const st = 151.2, sf = boxMat({ color: mix(P.blue, P.crust, 0.72), rough: 0.45, bump: 0 }); live.flood.push([sf, 0.3]);
    b.box(sf, 0.3, 4.6, 6.6, X - 0.05, 0, -st); strip2(n, shopM, 5.6, 2.9, 6, X - 0.22, 0.1, -st, W); for (const d of [-2.8, -1, 1, 2.8]) b.box(sf, 0.12, 3, 0.16, X - 0.26, 0, -st + d);
    const go = signMat(1024, 160, hex(mix(P.blue, P.crust, 0.75)), [], 0.9, (q) => { q.fillStyle = hex(mix(P.yellow, P.peach, 0.3)); q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '600 40px Georgia, serif'; q.fillText('THE SHOP AT', 512, 42); q.font = '700 72px Georgia, serif'; q.fillText('PLATFORM 9¾', 512, 106); }); live.dayGlow.push([go, 0.4]); panel(n, go, 6, 0.94, X - 0.24, 3.3, -st, W);
    for (const d of [-1.7, 0, 1.7]) { const q = new THREE.SphereGeometry(0.09, 10, 8); n.add(lampM, q, X - 0.55, 2.95, -T + d); strut(b, darkM, V3(X, 3.05, -T + d), V3(X - 0.55, 3.05, -T + d), 0.015); }
  }
  // ---- platforms 9 and 10: the gates at the concourse's north end and the low ridged roof of the suburban shed
  { panel(n, navy(1024, 80, [['Platforms 9 and 10', 0.5, '600 54px Helvetica, Arial, sans-serif', TX]]), 14, 1.1, -70, 3.6, -143, 0); for (const x of [-79, -70, -61]) b.cyl(M.steel, 0.16, 0.16, 4.8, x, 0, -143.2, 10); for (let x = -78; x < -61; x += 0.95) { b.box(M.steel, 0.28, 1.0, 1.7, x, 0, -144); b.box(white, 0.05, 0.95, 0.35, x + 0.3, 0.15, -144); }
    const dir = Math.atan2(28, 114), R9 = new THREE.Group(); void R9;
    const Lx = (t) => -91.5 + (t - 146) * 0.2465, Rx = (t) => (t < 199 ? WX - 0.1 : -42.8);   // its west wall, and the range on the east
    for (let t = 147; t < 256; t += 9) { const t2 = Math.min(256, t + 9), x0 = Lx(t), x1 = Rx(t + 1), xm = (a, u) => a + u; void xm; const w = x1 - x0, np = 3; for (let k = 0; k < np; k++) { const a = x0 + w * k / np, c = x0 + w * (k + 1) / np, m = (a + c) / 2, sl = Lx(t2) - x0, s2 = t >= 199 ? 0 : 0; const f = (x, u) => x + sl * (1 - (k + u) / np) + s2 * 0; for (const [mat, p] of [[slate, [[a, 7.2], [m, 9.4], 0, 0.5]], [KXS.glaze, [[m, 9.4], [c, 7.2], 0.5, 1]]]) { const [[xa, ya], [xb, yb], ua, ub] = p, q = quad([xa, ya, -t], [xb, yb, -t], [f(xb, ub), yb, -t2], [f(xa, ua), ya, -t2]); if (mat === KXS.glaze) q.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 2, 1, 0, 0, 2, 1, 2, 0], 2)); (mat === KXS.glaze ? n : b).add(mat, q); } if (k) b.cyl(steel, 0.18, 0.18, 7.2, a, 0, -t, 8); }
      strut(b, steel, V3(x0, 7.1, -t), V3(x1, 7.1, -t), 0.14); const q = quad([x0, 0, -t], [Lx(t2), 0, -t2], [Lx(t2), 7.3, -t2], [x0, 7.3, -t]); b.add(KXS.bw ||= (() => { const m = boxMat({ map: tex('kx_stock'), tile: [1.7, 1.7], color: mix(P.yellow, P.text, 0.3).lerp(P.peach, 0.12).lerp(P.o0, 0.28), rough: 0.92, side: THREE.DoubleSide }); live.flood.push([m, 0.35]); return m; })(), q); n.box(lampM, 0.3, 0.1, 5, x0 + w * 0.33 + 2.5, 6.4, -t - 3); n.box(lampM, 0.3, 0.1, 5, x0 + w * 0.66 + 2.5, 6.4, -t - 3); }
    slate.side = THREE.DoubleSide;
  }
  // ---- in the sheds: the footbridge, platform numbers over the buffers, red stops, benches
  { const z = -138.5; b.box(steel, 66, 0.35, 3.8, -8.9, 4.5, z); for (const d of [-1.9, 1.9]) { n.add(KXS.glass, new THREE.PlaneGeometry(66, 2.6), -8.9, 6.2, z + d); b.box(steel, 66, 0.18, 0.18, -8.9, 5.9, z + d); b.box(steel, 66, 0.22, 0.22, -8.9, 7.5, z + d); for (let x = -41; x < 24; x += 3.3) b.box(steel, 0.1, 2.8, 0.1, x, 4.8, z + d); }
    b.box(steel, 66, 0.16, 4.2, -8.9, 7.65, z); for (let x = -39; x < 24; x += 6.6) n.box(lampM, 1.6, 0.05, 0.2, x, 7.58, z); for (const x of [-37.5, -30.6 + 8.5, -11.4, -6.6, 6.4, 19]) b.box(steel, 0.35, 4.5, 0.35, x, 0, z);
    for (const [x, d] of [[-21.5, 1], [4.2, 1], [-37.5, 1]]) for (const e of [-1, 1]) { strut(b, M.steel, V3(x + e * 0.6, 4.6, z + 1.9), V3(x + e * 0.6, 0.1, z + 1.9 + 8.5 * d), 0.22, 0.22, 6); }   // the escalators down
    const no = (t) => navy(128, 192, [[t, 0.5, '700 110px Helvetica, Arial, sans-serif', TX]]);
    for (const [p, x, t] of [['8', -36, 28], ['7', -26, 28], ['6', -21.6, 28], ['5', -12.2, 28], ['4', -6, 16], ['3', 2.6, 16], ['2', 8, 16], ['1', 17.4, 16], ['0', 28, 20]]) { const m = no(p); for (const r of [0, Math.PI]) panel(n, m, 0.9, 1.35, x, 2.9, -t + (r ? -0.12 : 0.12), r); b.box(darkM, 1.0, 1.45, 0.2, x, 2.85, -t); b.box(darkM, 0.14, 2.9, 0.14, x, 0, -t); }
    const red = new THREE.MeshStandardMaterial({ color: mix(P.red, P.maroon, 0.25), roughness: 0.5 });
    for (const [x, t] of [[-32.7, 32.4], [-28.8, 32.4], [-18.9, 32.4], [-15.1, 32.4], [-3.8, 22.6], [-0.1, 22.6], [11.1, 22.2], [14.3, 22.4], [31.4, 32]]) { b.box(red, 2.5, 0.5, 0.4, x, -0.25, -t); for (const d of [-0.85, 0.85]) { b.box(red, 0.3, 1.4, 0.5, x + d, -1.35, -t); strut(b, red, V3(x + d, 0, -t + 0.1), V3(x + d, -1.3, -t + 1.5), 0.1); b.cyl(darkM, 0.2, 0.2, 0.01, x + d, 0.0, -t - 0.2, 12); } }
    for (const x of [-38.2, -23, -6.5, 5.6, 20.5]) for (let t = 52; t < 235; t += 17) { if (Math.abs(t - 138) < 12) continue; b.box(M.steel, 0.5, 0.08, 2.2, x, 0.44, -t); for (const d of [-0.8, 0.8]) b.box(darkM, 0.4, 0.44, 0.08, x, 0, -t + d); }
  }
  b.done(g); for (const m of n.done(g, false)) m.renderOrder = m.material.transparent ? 2 : 0;
  // where the tour looks
  const c = KXS.at(-9, 60); SIGHTS.kingsx = { at: [c[0], c[2]], y: 12, h: 23 }; PLACES.kingsx = new THREE.Vector3(...KXS.at(-9, 7, 27));
  PLACES.nine = new THREE.Vector3(...KXS.at(WX, 145.2, 2.2));
}
// ---------------------------------------------------------------------------------------------- people in the station
// passengers on the concourse and the platforms: they stroll between points of their hall, more in the rush hours, few at night
const CROWD = {};
function crowd(grp, zones, total) {   // zones: [x0, x1, z0, z1, y, share]; people keep inside their zone
  const coat = new THREE.MeshStandardMaterial({ roughness: 0.9 }), rest = new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true });
  const A = [], B = [], put = (g, col) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) col.toArray(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); B.push(g); };
  const skin = mix(P.peach, P.text, 0.45).lerp(P.s2, 0.15), trous = mix(P.crust, P.s1, 0.5), hair = mix(P.crust, P.peach, 0.15);
  { const t = new THREE.CylinderGeometry(0.17, 0.225, 0.68, 10); t.scale(1.1, 1, 0.72); t.translate(0, 1.12, 0); A.push(t); const sh = new THREE.SphereGeometry(0.187, 10, 6, 0, 6.3, 0, 1.6); sh.scale(1.1, 0.55, 0.75); sh.translate(0, 1.45, 0); A.push(sh);
    for (const s of [-1, 1]) { const arm = new THREE.CylinderGeometry(0.058, 0.045, 0.62, 6); arm.rotateZ(s * 0.12); arm.translate(s * 0.245, 1.15, 0.02); A.push(arm); const l = new THREE.CylinderGeometry(0.085, 0.055, 0.8, 7); l.rotateX(s * 0.17); l.translate(s * 0.09, 0.42, s * 0.05); put(l, trous); const f = new THREE.BoxGeometry(0.09, 0.07, 0.24); f.translate(s * 0.09, 0.035, s * -0.02 + 0.04); put(f, P.crust); const h = new THREE.SphereGeometry(0.045, 6, 5); h.translate(s * 0.285, 0.83, 0.02); put(h, skin); }
    const n = new THREE.CylinderGeometry(0.05, 0.06, 0.12, 8); n.translate(0, 1.53, 0); put(n, skin); const h = new THREE.SphereGeometry(0.105, 12, 9); h.scale(0.92, 1.15, 1); h.translate(0, 1.66, 0.01); put(h, skin); const k = new THREE.SphereGeometry(0.113, 12, 8, 0, 6.3, 0, 1.5); k.scale(0.95, 1.12, 1.02); k.rotateX(-0.35); k.translate(0, 1.675, -0.008); put(k, hair); }
  const im = new THREE.InstancedMesh(mergeGeometries(A.map((g) => (g.index ? g.toNonIndexed() : g))), coat, total), im2 = new THREE.InstancedMesh(mergeGeometries(B), rest, total), r = mulberry(77), cols = [P.s2, P.base, P.crust, P.blue, P.maroon, P.o0, P.s0, P.peach, P.green, P.s1, P.o2], list = [], sum = zones.reduce((s, z) => s + z[5], 0);
  for (let i = 0; i < total; i++) { let k = r() * sum, z = zones[0]; for (const q of zones) { k -= q[5]; if (k <= 0) { z = q; break; } } const pt = () => [z[0] + r() * (z[1] - z[0]), z[2] + r() * (z[3] - z[2])]; const a = pt(), c = r() < 0.35 ? a : pt(); list.push({ a, c, y: z[4], L: Math.hypot(a[0] - c[0], a[1] - c[1]), v: 0.9 + r() * 0.6, p: r() * 1000, ry: r() * 6.28 }); im.setColorAt(i, mix(cols[r() * cols.length | 0], P.s0, 0.45 + r() * 0.25)); }
  for (const m of [coat, rest]) { m.emissive = new THREE.Color(0.05, 0.05, 0.07); }
  im.castShadow = im2.castShadow = true; im.frustumCulled = im2.frustumCulled = false; grp.add(im, im2); const M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), S = new THREE.Vector3(), cam = new THREE.Vector3();
  return (ms, hour) => {
    const busy = [0.06, 0.03, 0.02, 0.02, 0.04, 0.2, 0.5, 0.85, 1, 0.85, 0.65, 0.65, 0.7, 0.7, 0.65, 0.75, 0.9, 1, 1, 0.8, 0.6, 0.45, 0.32, 0.18], h = Math.floor(hour), f = hour - h; im.count = Math.round(total * (busy[h] * (1 - f) + busy[(h + 1) % 24] * f));
    cam.copy(camera.position); grp.worldToLocal(cam);   // nobody stands in the camera's way
    for (let i = 0; i < im.count; i++) { const w = list[i], s = ms / 1000 * w.v + w.p; if (w.L < 0.5) { p.set(w.a[0], w.y, w.a[1]); q.setFromAxisAngle(Y, w.ry + Math.sin(s * 0.1) * 0.5); } else { const u = (s % (2 * w.L)) / w.L, k = u < 1 ? u : 2 - u; p.set(w.a[0] + (w.c[0] - w.a[0]) * k, w.y + Math.abs(Math.sin(s * 3.6)) * 0.035, w.a[1] + (w.c[1] - w.a[1]) * k); q.setFromAxisAngle(Y, Math.atan2(w.c[0] - w.a[0], w.c[1] - w.a[1]) + (u < 1 ? 0 : Math.PI)); } S.setScalar(0.93 + (i * 7 % 10) * 0.016); if (Math.hypot(p.x - cam.x, p.z - cam.z) < 2 && Math.abs(p.y + 1 - cam.y) < 2.2) S.setScalar(0); M4.compose(p, q, S); im.setMatrixAt(i, M4); im2.setMatrixAt(i, M4); }
    im2.count = im.count; im.instanceMatrix.needsUpdate = im2.instanceMatrix.needsUpdate = true;
  };
}
CROWD.kx = crowd(KXS.g, [[-104, -64, -118, -40, 0, 9], [-72, -59, -40, -14, 0, 2], [-41, -10, -27, -11, 0, 2.5], [-8, 23, -15, -10, 0, 1.5], [-40.5, -35.4, -250, -34, 0, 1.6], [-26, -21.5, -250, -34, 0, 1.2], [-13, -10.2, -240, -34, 0, 1], [-8, -5.7, -240, -30, 0, 1], [2.2, 8.8, -240, -30, 0, 1.4], [16.4, 23.5, -240, -30, 0, 1.4], [-45, 25, 2, 45, 0, 5]], 420);
function updateStations(ms, night) {   // called every frame while the stations are near (updateTrains)
  for (const [m, k] of live.dayGlow) m.emissiveIntensity = Math.max(m.emissiveIntensity, k);
  for (const [m, k] of [...live.dayFlood, ...(RAIL.floorDay || [])]) m.userData.U.glow.value = Math.max(m.userData.U.glow.value, k);
  const d = camera.position.distanceTo(WEST.localToWorld(v3.set(-400, 0, -3400))); if (d > 1500) return;
  const hour = ((ms / 36e5) % 24 + 24) % 24; for (const f of KXS.tick) f(ms, hour); for (const k in CROWD) CROWD[k](ms, hour);
}
//</KINGSX>
//<STPANCRAS>
// ---------------------------------------------------------------------------------------------- St Pancras, by hand
// W. H. Barlow's shed 1868 (74.8 m wall to wall in one span), G. G. Scott's Midland Grand Hotel 1868–76, the extension of
// 2007. Heights from the Environment Agency's LiDAR, the listing text and photographs. The group's frame: x along the front
// towards the east-north-east, z minus the metres along the tracks (V below), y above Pancras Road; the deck lies 6.3 m up.
export const SPS = { g: new THREE.Group(), tick: [] };
{
  const g = SPS.g; g.position.set(-400.91, 0, -3245.09); g.rotation.y = Math.atan2(0.55704, 0.83048); WEST.add(g); g.updateMatrixWorld(true);
  SPS.at = (u, v, y = 0) => [-400.91 + 0.83048 * u - 0.55704 * v, y, -3245.09 - 0.55704 * u - 0.83048 * v];
  const b = new Build(), n = new Build(), D = RAIL.SPY, AXU = -40.5, V0 = 8.6, V1 = V0 + 23 * 8.94, HALF = 37.4;
  const redC = mix(P.maroon, P.peach, 0.58).lerp(P.o1, 0.16);
  const RB = boxMat({ map: tex('spx_red'), tile: [2.2, 2.2], color: redC, rough: 0.88, bump: 0.03 }); live.flood.push([RB, 0.26]);
  const RI2 = boxMat({ map: tex('spx_red'), tile: [2.2, 2.2], color: redC, rough: 0.88, bump: 0.03, side: THREE.DoubleSide }); live.flood.push([RI2, 0.5]); live.dayFlood.push([RI2, 0.2]);
  const stC = mix(P.yellow, P.text, 0.55).lerp(P.o2, 0.22), ST = boxMat({ map: tex('ashlar'), tile: [3, 3], color: stC, rough: 0.85 }), FZ = boxMat({ map: tex('spx_frieze'), tile: [3.2, 1.6], color: stC, rough: 0.85, bump: 0.05 }); live.flood.push([ST, 0.36], [FZ, 0.45]);
  const GR = boxMat({ color: mix(P.o1, P.text, 0.35), rough: 0.5, bump: 0 }); live.flood.push([GR, 0.6]);
  const SL = boxMat({ map: tex('spx_slate'), tile: [2.6, 2.6], color: mix(P.o0, P.teal, 0.12), rough: 0.65, side: THREE.DoubleSide }), LD = boxMat({ color: mix(P.o2, P.sky, 0.3), rough: 0.45, metal: 0.4, bump: 0, side: THREE.DoubleSide }); live.flood.push([LD, 0.1]);
  const IR = new THREE.MeshStandardMaterial({ color: mix(P.maroon, P.crust, 0.6), roughness: 0.6, metalness: 0.4 });
  const BL = boxMat({ color: mix(P.sky, P.blue, 0.45).lerp(P.o2, 0.4), rough: 0.5, metal: 0.2, bump: 0, side: THREE.DoubleSide }); live.flood.push([BL, 0.38]); live.dayFlood.push([BL, 0.16]);
  const WT = boxMat({ color: mix(P.text, P.o2, 0.1), rough: 0.5, bump: 0, side: THREE.DoubleSide }); live.flood.push([WT, 0.3]);
  const BD = boxMat({ color: mix(P.yellow, P.o2, 0.6).lerp(P.text, 0.15), rough: 0.9, bump: 0, side: THREE.DoubleSide }); live.flood.push([BD, 0.35]); live.dayFlood.push([BD, 0.2]);
  const lampM = new THREE.MeshStandardMaterial({ color: P.text, emissive: mix(P.text, P.yellow, 0.3), emissiveIntensity: 0, roughness: 0.3 }); live.lampMats.push(lampM);

  // ---- Gothic windows: drawn once per kind — striped voussoirs, granite shafts, tracery — and set on the real wall
  const red = hex(redC.clone().lerp(P.crust, 0.05)), red2 = hex(redC.clone().lerp(P.crust, 0.35)), cream = hex(stC.clone().lerp(P.text, 0.2)), shaft = hex(mix(P.o1, P.o2, 0.5));
  const gothic = (kind, k) => {
    const W = 256, H = 448, mk = (em) => canvasTex(W, H, (q) => {
      q.clearRect(0, 0, W, H); const fill = em ? '#000' : null, glass = (path) => { const gr = q.createLinearGradient(0, 0, 0, H); if (em) { gr.addColorStop(0, '#e9b96c'); gr.addColorStop(1, '#ffdf9e'); } else { gr.addColorStop(0, hex(mix(P.crust, P.blue, 0.35))); gr.addColorStop(1, hex(mix(P.crust, P.blue, 0.12))); } q.fillStyle = gr; q.fill(path); if (!em) { q.save(); q.clip(path); q.strokeStyle = hex(mix(P.maroon, P.crust, 0.35)); q.lineWidth = 4; for (let y = 60; y < H; y += 74) { q.beginPath(); q.moveTo(0, y); q.lineTo(W, y); q.stroke(); } q.restore(); } };
      const arch = (cx, w, y0, y1, pt) => { const p = new Path2D(), r = w / 2, s = y1 + (pt ? w * 0.86 : r); p.moveTo(cx - r, y0); p.lineTo(cx - r, s); if (pt) { p.arc(cx + r, s, w, Math.PI, Math.PI * 4 / 3); p.arc(cx - r, s, w, -Math.PI / 3, 0); } else p.arc(cx, s, r, Math.PI, 0); p.lineTo(cx + r, y0); p.closePath(); return p; };
      const vous = (cx, w, y1, pt, t) => { const r = w / 2, s = y1 + (pt ? w * 0.86 : r), N = pt ? 8 : 15; for (let i = 0; i < (pt ? 2 * N : N); i++) { q.fillStyle = fill || (i % 2 ? cream : red2); q.beginPath(); if (pt) { const left = i < N, a0 = left ? Math.PI + (i / N) * Math.PI / 3 : -Math.PI / 3 + ((i - N) / N) * Math.PI / 3, a1 = a0 + Math.PI / 3 / N, c = left ? cx + r : cx - r; q.arc(c, s, w, a0, a1); q.arc(c, s, w + t, a1, a0, true); } else { const a0 = Math.PI + i / N * Math.PI, a1 = a0 + Math.PI / N; q.arc(cx, s, r, a0, a1); q.arc(cx, s, r + t, a1, a0, true); } q.fill(); } q.strokeStyle = fill || cream; q.lineWidth = 6; q.beginPath(); if (pt) { q.arc(cx + r, s, w + t + 4, Math.PI, Math.PI * 4 / 3); q.arc(cx - r, s, w + t + 4, -Math.PI / 3, 0); } else q.arc(cx, s, r + t + 4, Math.PI, 0); q.stroke(); };
      const col = (x, y0, y1, w = 14) => { q.fillStyle = fill || shaft; q.fillRect(x - w / 2, y1, w, y0 - y1); q.fillStyle = fill || cream; q.fillRect(x - w * 0.8, y1 - 10, w * 1.6, 16); q.fillRect(x - w * 0.75, y0 - 12, w * 1.5, 12); };
      const stone = (p) => { q.fillStyle = fill || cream; q.fill(p); };
      if (kind === 'A') { vous(128, 176, 44, false, 34); stone(arch(128, 176, H, 44, false)); for (const x of [88, 168]) glass(arch(x, 66, H - 14, 96, false)); { const p = new Path2D(); p.arc(128, 92, 24, 0, 7); glass(p); } col(128, H, 150); col(44, H, 132); col(212, H, 132); }
      if (kind === 'B') { vous(128, 170, 34, true, 32); stone(arch(128, 170, H, 34, true)); for (const x of [90, 166]) glass(arch(x, 58, H - 14, 158, true)); { const p = new Path2D(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; p.moveTo(128 + Math.cos(a) * 14 + 13, 122 + Math.sin(a) * 14); p.arc(128 + Math.cos(a) * 14, 122 + Math.sin(a) * 14, 13, 0, 7); } glass(p); } col(128, H, 226); col(48, H, 186); col(208, H, 186); }
      if (kind === 'C') { for (const x of [68, 188]) { vous(x, 82, 60, true, 20); stone(arch(x, 82, H, 60, true)); glass(arch(x, 58, H - 14, 92, true)); } col(128, H, 140, 18); col(22, H, 140); col(234, H, 140); }
      if (kind === 'D') { for (const x of [48, 128, 208]) { vous(x, 54, 90, false, 13); stone(arch(x, 54, H, 90, false)); glass(arch(x, 40, H - 12, 106, false)); } for (const x of [8, 88, 168, 248]) col(x, H, 130, 13); }
      if (kind === 'S') { vous(128, 150, 40, true, 36); stone(arch(128, 150, H, 40, true)); glass(arch(128, 118, H - 14, 74, true)); }
    });
    const a = mk(false), m = new THREE.MeshStandardMaterial({ map: a, emissiveMap: mk(true), emissive: 0xffffff, emissiveIntensity: 0, alphaTest: 0.5, roughness: 0.55 }); m.userData.k = k; live.windowMats.push(m); return m;
  };
  const GW = {}; for (const k of 'ABCDS') GW[k] = [gothic(k, 0.05), gothic(k, 0.85), gothic(k, 0.1), gothic(k, 0.55)];
  let gi = 0; const gw = (kind, w, h, x, y, z, ry, bd = b) => panel(bd, GW[kind][(gi++ * 7 + (gi >> 2)) % 4], w, h, x + Math.sin(ry) * 0.05, y, z + Math.cos(ry) * 0.05, ry);
  const railT = canvasTex(256, 128, (q, w, h) => { q.clearRect(0, 0, w, h); q.strokeStyle = '#fff'; q.lineWidth = 9; q.strokeRect(-9, 6, w + 18, h - 10); q.lineWidth = 6; for (let i = 0; i < 4; i++) { q.strokeRect(i * 64 + 4, 6, 56, h - 12); q.beginPath(); q.arc(i * 64 + 32, 64, 20, 0, 7); q.moveTo(i * 64 + 4, 10); q.lineTo(i * 64 + 60, h - 10); q.moveTo(i * 64 + 60, 10); q.lineTo(i * 64 + 4, h - 10); q.stroke(); } }); railT.wrapS = THREE.RepeatWrapping;
  const railM = new THREE.MeshStandardMaterial({ map: railT, color: mix(P.maroon, P.crust, 0.45), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6 });
  const rail = (w, h, x, y, z, ry) => strip2(b, railM, w, h, 2, x, y, z, ry);
  const mergeCone = (mat, r, h, x, y, z, seg = 8, ry = 0) => { const c = new THREE.ConeGeometry(r, h, seg); c.translate(0, h / 2, 0); b.add(mat, c, x, y, z, ry); };
  const finial = (x, y, z, h = 1.6) => { b.cyl(IR, 0.06, 0.03, h, x, y, z, 5); const s = new THREE.SphereGeometry(0.16, 7, 5); b.add(IR, s, x, y + h * 0.45, z); };
  // a banded turret with an open arcaded stage and a lead spire
  const turret = (x, z, r, y0, y1, tip) => { b.cyl(RB, r, r, y1 - y0, x, y0, z, 12); for (let y = y0 + 1; y < y1 - 3; y += 2) b.cyl(ST, r * 1.02, r * 1.02, 0.35, x, y, z, 12); b.cyl(ST, r * 0.8, r * 1.25, 0.9, x, y1 - 3.4, z, 12); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; b.cyl(GR, 0.13, 0.13, 2.4, x + Math.cos(a) * r * 1.12, y1 - 2.5, z + Math.sin(a) * r * 1.12, 6); } b.cyl(ST, r * 1.32, r * 1.32, 0.5, x, y1 - 0.2, z, 12); mergeCone(LD, r * 1.15, tip - y1 - 0.3, x, y1 + 0.3, z, 8); finial(x, tip - 0.3, z); };
  const chimney = (x, y, z, ry, h = 5, k = 4) => { b.box(RB, k * 0.75 + 0.5, h * 0.45, 1.5, x, y, z, ry); b.box(ST, k * 0.75 + 0.8, 0.3, 1.8, x, y + h * 0.45, z, ry); for (let i = 0; i < k; i++) { const o = (i - (k - 1) / 2) * 0.75, cx = x + Math.cos(ry) * o, cz = z - Math.sin(ry) * o; b.cyl(RB, 0.32, 0.3, h * 0.5, cx, y + h * 0.48, cz, 8); b.cyl(ST, 0.36, 0.42, 0.4, cx, y + h * 0.96, cz, 8); } };
  const stepGable = (x, z, ry, w, y, steps) => { const dx = Math.cos(ry), dz = -Math.sin(ry); for (let i = 0; i < steps; i++) { const ww = w * (1 - i / steps); b.box(RB, ww, 1.3, 0.9, x, y + i * 1.3, z, ry); for (const s of [-1, 1]) { const o = s * (ww / 2 - w / steps / 4); b.box(ST, w / steps / 2 + 0.25, 0.25, 1.1, x + dx * o, y + (i + 1) * 1.3, z + dz * o, ry); } } b.box(ST, 0.7, 1.5, 0.7, x, y + steps * 1.3, z, ry); finial(x, y + steps * 1.3 + 1.5, z); const c = new THREE.CircleGeometry(w * 0.13, 20); c.rotateY(ry); b.add(ST, c, x + Math.sin(ry) * 0.48, y + 2.6, z + Math.cos(ry) * 0.48); const c2 = new THREE.CircleGeometry(w * 0.085, 20); c2.rotateY(ry); b.add(M.dark, c2, x + Math.sin(ry) * 0.5, y + 2.6, z + Math.cos(ry) * 0.5); };

  // ---- a wing of the hotel along a path [[x, z], ...] walked with the street on its right hand; one bay per step
  // rows: storeys above y0; the mansard with two rows of gabled dormers, the chimneys on the flat
  function wing(path, y0, depth, o = {}) {
    const N = path.length - 1, nrm = path.map((_, i) => { const a = path[Math.max(0, i - 1)], c = path[Math.min(N, i + 1)], L = Math.hypot(c[0] - a[0], c[1] - a[1]); return [-(c[1] - a[1]) / L, (c[0] - a[0]) / L]; });
    const off = (i, d, y) => [path[i][0] + nrm[i][0] * d, y, path[i][1] + nrm[i][1] * d], top = y0 + 25.6;
    const loft = (mat, sec) => { for (let i = 0; i < N; i++) for (let k = 0; k + 1 < sec.length; k++) b.add(mat, quad(off(i, ...sec[k]), off(i + 1, ...sec[k]), off(i + 1, ...sec[k + 1]), off(i, ...sec[k + 1]))); };
    loft(RI2x(), [[0, 0], [0, top]]); loft(RI2x(), [[-depth, 0], [-depth, top - 1]].reverse());
    loft(SL, [[-1.2, top + 0.2], [-6.8, top + 6.6]]); loft(LD, [[-6.8, top + 6.6], [-depth + 5, top + 6.6]]); loft(SL, [[-depth + 5, top + 6.6], [-depth, top - 1]]);
    for (const e of [0, N]) { const s = [[0, 0], [0, top], [-1.2, top + 0.2], [-6.8, top + 6.6], [-depth + 5, top + 6.6], [-depth, top - 1], [-depth, 0]]; for (let k = 1; k + 1 < s.length; k++) b.add(RI2x(), quad(off(e, ...s[0]), off(e, ...s[k]), off(e, ...s[k + 1]), off(e, ...s[k + 1]))); }
    for (let i = 0; i < N; i++) {
      const A = path[i], B = path[i + 1], w = Math.hypot(B[0] - A[0], B[1] - A[1]), x = (A[0] + B[0]) / 2, z = (A[1] + B[1]) / 2, ry = Math.atan2(-(B[1] - A[1]), B[0] - A[0]), nx = Math.sin(ry), nz = Math.cos(ry);
      const at = (d) => [x + nx * d, z + nz * d], bx = (mat, ww, h, dd, d, y) => b.box(mat, ww, h, dd, x + nx * d, y, z + nz * d, ry);
      if (!(o.skip && o.skip(i))) { gw('A', 3.3, 6.5, x, y0 + 0.9, z, ry); gw('B', 3.2, 5.6, x, y0 + 8.75, z, ry); gw('C', 3.0, 4.4, x, y0 + 15.1, z, ry); gw('D', 3.4, 4.4, x, y0 + 20.3, z, ry); }
      for (const [y, h, d] of [[0, 0.8, 0.5], [7.75, 0.5, 0.35], [14.5, 0.4, 0.3], [19.85, 0.35, 0.25]]) bx(ST, w + 0.12, h, d, d / 2 - 0.1, y0 + y);
      bx(ST, w + 0.1, 0.22, 1.1, 0.45, y0 + 8.25); rail(w, 0.95, ...[at(0.95)[0], y0 + 8.45, at(0.95)[1]], ry); bx(ST, 2.7, 0.2, 0.9, 0.4, y0 + 14.9); rail(2.6, 0.85, at(0.8)[0], y0 + 15.05, at(0.8)[1], ry);
      for (let k = -1; k <= 1; k++) b.box(ST, 0.3, 0.7, 0.7, x + nx * 0.3 + Math.cos(ry) * k * w / 3, y0 + 7.6, z + nz * 0.3 - Math.sin(ry) * k * w / 3, ry);
      bx(FZ, w + 0.1, 1.0, 0.5, 0.15, y0 + 24.6); for (let k = -4; k < 5; k++) b.box(ST, 0.2, 0.5, 0.6, x + nx * 0.35 + Math.cos(ry) * k * w / 9, y0 + 25.4, z + nz * 0.35 - Math.sin(ry) * k * w / 9, ry); bx(ST, w + 0.15, 0.35, 1.1, 0.25, y0 + 25.85); bx(ST, w + 0.12, 0.18, 0.4, 0.4, y0 + 27.0); for (let k = -3; k <= 3; k++) b.box(ST, 0.18, 0.85, 0.22, x + nx * 0.4 + Math.cos(ry) * k * w / 7, y0 + 26.2, z + nz * 0.4 - Math.sin(ry) * k * w / 7, ry);
      const dorm = (d, y, ww, h) => { const [cx, cz] = at(d); b.box(LD, ww, h, 2.4, cx - nx * 1.1, y, cz - nz * 1.1, ry); panel(b, sashes[(i * 3 + (h > 2 ? 1 : 2)) % 4], ww * 0.62, h * 0.8, cx + nx * 0.12, y + 0.15, cz + nz * 0.12, ry); const s = new THREE.Shape(); s.moveTo(-ww / 2 - 0.3, 0); s.lineTo(ww / 2 + 0.3, 0); s.lineTo(0, ww * 1.15); s.closePath(); const e = new THREE.ExtrudeGeometry(s, { depth: 3.6, bevelEnabled: false }); e.translate(0, 0, -3.3); e.rotateY(ry); b.add(LD, e, cx, y + h, cz); finial(cx, y + h + ww * 1.1, cz, 0.9); };
      dorm(-2.1, top + 1.0, 1.7, 1.9); if (i % 2) dorm(-4.6, top + 3.9, 1.3, 1.3);
      if (o.back) { const [bxx, bz] = at(-depth), r2 = ry + Math.PI; gw('A', 3.0, 6.3, bxx, y0 + 0.9, bz, r2); gw('B', 2.8, 5.4, bxx, y0 + 8.6, bz, r2); gw('C', 2.7, 4.2, bxx, y0 + 15.1, bz, r2); gw('C', 2.7, 3.8, bxx, y0 + 20, bz, r2); for (const [y, h] of [[0, 0.8], [7.6, 0.45], [14.4, 0.35], [19.4, 0.3], [24, 0.7]]) bx(ST, w + 0.1, h, 0.4, -depth - 0.1, y0 + y); }
      if (i % 3 === 1) chimney(...[at(-8.2)[0], top + 5.6, at(-8.2)[1]], ry, 6.4, 5);
    }
  }
  function RI2x() { return SPS.rb2 ||= (() => { const m = boxMat({ map: tex('spx_red'), tile: [2.2, 2.2], color: redC, rough: 0.88, bump: 0.03, side: THREE.DoubleSide }); live.flood.push([m, 0.3]); live.dayFlood.push([m, 0.07]); return m; })(); }
  const FY = 5.5, FZ0 = 15;   // the forecourt's level; the main front's plane
  // the main front: 23 bays between the towers, two shallow bays with oriels and crow-stepped gables
  wing(rowsOf(24, (i) => [-99.8 + i * 4.0, FZ0]), FY, 19, { skip: (i) => i === 5 || i === 16, back: true });
  for (const i of [5, 16]) { const x = -99.8 + (i + 0.5) * 4.0; b.box(RB, 7.4, 27.4, 1.6, x, FY, FZ0 + 0.5); for (const [y, h] of [[0, 0.8], [7.75, 0.5], [14.5, 0.4], [19.85, 0.35], [24.6, 1.2]]) b.box(y > 24 ? FZ : ST, 7.7, h, 2.1, x, FY + y, FZ0 + 0.5);
    for (const d of [-1.9, 1.9]) { gw('A', 3.2, 6.4, x + d, FY + 0.9, FZ0 + 1.3, 0); gw('D', 3.0, 4.0, x + d, FY + 20.4, FZ0 + 1.3, 0); }
    b.cyl(ST, 0.5, 2.5, 1.8, x, FY + 7.4, FZ0 + 1.3, 8, Math.PI / 8); b.cyl(RB, 2.35, 2.35, 10.4, x, FY + 9.2, FZ0 + 1.3, 8, Math.PI / 8); for (const y of [9.1, 14.2, 19.3]) b.cyl(ST, 2.6, 2.6, 0.5, x, FY + y, FZ0 + 1.3, 8, Math.PI / 8); for (const a of [-Math.PI / 4, 0, Math.PI / 4]) for (const y of [9.7, 14.9]) gw('S', 1.5, 4.2, x + Math.sin(a) * 2.18, FY + y, FZ0 + 1.3 + Math.cos(a) * 2.18, a); mergeCone(ST, 2.6, 2.4, x, FY + 19.8, FZ0 + 1.3, 8, Math.PI / 8);
    stepGable(x, FZ0 + 0.2, 0, 7.4, FY + 27.2, 5); for (const s of [-1, 1]) chimney(x + s * 4.6, FY + 27, FZ0 - 2.5, 0, 8.5, 2); }
  b.box(RB, 108, FY, 20, -46, 0, 5);
  // ---- the forecourt: a terrace over an arcade of shops on Euston Road, a pierced parapet, globe lanterns, broad steps
  { const TZ = 34, x0 = -101, x1 = -4; b.box(boxMat({ map: tex('kx_platform'), tile: [3, 3], color: mix(P.o1, P.text, 0.25), rough: 0.85 }), x1 - x0, 0.25, TZ - FZ0, (x0 + x1) / 2, FY - 0.25, (TZ + FZ0) / 2);
    b.box(RB, x1 - x0, FY - 0.25, 0.8, (x0 + x1) / 2, 0, TZ - 0.4); b.box(RB, 0.8, FY - 0.25, TZ - FZ0, x0 + 0.4, 0, (TZ + FZ0) / 2); b.box(RB, 0.8, FY - 0.25, TZ - FZ0, x1 - 0.4, 0, (TZ + FZ0) / 2);
    for (let x = x0 + 3.4; x < x1 - 2; x += 5.35) { const q = new THREE.ShapeGeometry(archS(4.1, 4.3), 14), u = q.attributes.uv, p = q.attributes.position; for (let k = 0; k < p.count; k++) u.setXY(k, p.getX(k) / 8 + 0.3, p.getY(k) / 4.4); n.add(shopM, q, x, 0, TZ + 0.03); for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI, v = new THREE.BoxGeometry(0.62, 0.66, 0.3); v.rotateZ(a); b.add(i % 2 ? RB : ST, v, x + Math.cos(a) * 2.35, 2.25 + Math.sin(a) * 2.35, TZ + 0.1); } b.box(ST, 0.9, 2.3, 0.4, x + 2.68, 0, TZ + 0.1); }
    b.box(FZ, x1 - x0, 0.7, 0.5, (x0 + x1) / 2, FY - 0.55, TZ); b.box(ST, x1 - x0, 0.2, 0.55, (x0 + x1) / 2, FY + 1.05, TZ); for (let x = x0 + 0.5; x < x1; x += 0.9) b.box(ST, 0.3, 0.9, 0.3, x, FY + 0.15, TZ);
    for (let x = x0 + 6; x < x1; x += 11.5) for (const z of [FZ0 + 5, TZ - 1.6]) { b.cyl(IR, 0.13, 0.07, 4.2, x, FY, z, 8); for (const d of [-0.55, 0.55, 0]) { n.add(lampM, new THREE.SphereGeometry(0.24, 10, 8), x + d, FY + (d ? 4.2 : 4.75), z); if (d) strut(b, IR, V3(x, FY + 3.9, z), V3(x + d, FY + 4.1, z), 0.04); } }
    for (let i = 0; i < 5; i++) b.box(ST, 38 - i * 1.4, 0.16, 5.5 - i, -52, FY + i * 0.16, FZ0 + 9.5);
  }
  // ---- the west tower over the departure arch
  { const X = -108.3, Z = 5, W = 16.8, DZ = 20, zf = Z + DZ / 2, Y = FY;
    const o = [[-W / 2, 0], [W / 2, 0], [W / 2, 45], [-W / 2, 45]].map(([x, y]) => [X + x, y]);
    const pt = (cx, w, y0, ys) => { const p = new THREE.Path(), r = w / 2; p.moveTo(cx - r, y0); p.lineTo(cx - r, ys); p.absarc(cx + r, ys, w, Math.PI, Math.PI * 2 / 3, true); p.absarc(cx - r, ys, w, Math.PI / 3, 0, true); p.lineTo(cx + r, y0); p.closePath(); return p; };
    const sh = new Build(), holes = [pt(X, 7, 0.02, 9.5), pt(X - 6, 2.3, 0.02, 4), pt(X + 6, 2.3, 0.02, 4)];
    wallT(sh, RB, o, holes, zf, 1.2); wallT(sh, RB, o, [pt(X, 7, 0.02, 9.5)], zf - DZ + 1.2, 1.2); for (const s of [-1, 1]) sh.box(RB, 1.2, 45, DZ - 0.2, X + s * (W / 2 - 0.6), 0, Z); sh.box(RB, W, 0.6, DZ, X, 17, Z); sh.box(RB, W - 1, 0.6, DZ - 1, X, 44, Z);
    for (const s of [-1, 1]) sh.box(RI2, 0.5, 16, DZ - 2, X + s * 4.6, 0, Z);
    for (const [m, l] of sh.by) for (const q of l) { q.translate(0, Y, 0); (b.by.get(m) || b.by.set(m, []).get(m)).push(q); }
    b.box(RB, W, Y, DZ, X, 0, Z);
    for (const s of [-1, 1]) { b.box(GR, 1.3, 9.3, 1.6, X + s * 4.05, Y, zf + 0.35); b.box(ST, 1.7, 0.8, 2, X + s * 4.05, Y + 9.1, zf + 0.35); }
    for (const [r, m2, t] of [[7.35, [ST, RB], 0.75], [8.25, [FZ, FZ], 0.8]]) for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const a = (i + 0.5) / 9 * Math.PI / 3, q = new THREE.BoxGeometry(t, r * Math.PI / 27 + 0.04, 0.6); q.rotateZ(a); const c = X - 3.5; const px = c + Math.cos(a) * (r + 0.05); b.add(m2[i % 2], q.applyMatrix4(new THREE.Matrix4().makeScale(s, 1, 1)), s > 0 ? px : 2 * X - px, Y + 9.5 + Math.sin(a) * (r + 0.05), zf + 0.25); }
    panel(n, (() => { const m = signMat(512, 128, 'rgba(0,0,0,0)', [], 1, (q) => { q.clearRect(0, 0, 512, 128); q.fillStyle = hex(mix(P.text, P.yellow, 0.3)); q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '600 74px Georgia, serif'; q.fillText('ST PANCRAS', 256, 64); }); m.transparent = true; return m; })(), 5.2, 1.3, X, Y + 10.4, zf - 0.4);
    n.box(lit(mix(P.yellow, P.peach, 0.4), 0.7), 6.8, 0.1, 14, X, Y + 13.4, Z);
    const band = (y, h, m, d = 0.5) => b.box(m, W + d, h, DZ + d, X, Y + y, Z);
    for (const [y, h] of [[16.2, 0.6], [22.4, 0.35], [28, 0.5], [34.2, 0.4], [41.8, 0.4]]) band(y, h, ST); band(26.4, 1.4, FZ, 0.35); band(35, 0.9, FZ, 0.6); band(42.8, 1.5, FZ, 0.9); band(44.4, 0.6, ST, 1.4);
    for (const [ry, dx, dz, w] of [[0, 0, DZ / 2, W], [Math.PI, 0, -DZ / 2, W], [Math.PI / 2, W / 2, 0, DZ], [-Math.PI / 2, -W / 2, 0, DZ]]) { const x = X + dx, z = Z + dz, cx = Math.cos(ry), sz = -Math.sin(ry); for (const k of [-1, 0, 1]) { const px = x + cx * k * 3.7, pz = z + sz * k * 3.7; for (const [t, h, y] of [['B', 5.2, 17.1], ['C', 3.6, 22.8], ['C', 5, 28.9], ['B', 5.6, 36.1]]) gw(t, 3.3, h, px, Y + y, pz, ry); } for (const y of [16.8, 28.4, 35.8]) rail(w - 4, 1, x + Math.sin(ry) * 0.7, Y + y, z + Math.cos(ry) * 0.7, ry); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) turret(X + sx * (W / 2 - 0.1), Z + sz * (DZ / 2 - 0.1), 1.35, Y + 16, Y + 48.5, Y + 61);
    // the steep mansard with gabled windows, its crest and the chimneys
    { const s = [[W / 2 - 1.6, DZ / 2 - 1.6, 45], [W / 2 - 5.2, DZ / 2 - 5.2, 56]]; for (let i = 0; i < 4; i++) { const c = [[-1, 1], [1, 1], [1, -1], [-1, -1]], a = c[i], e = c[(i + 1) % 4], p = (q, k) => [X + q[0] * s[k][0], Y + s[k][2], Z + q[1] * s[k][1]]; b.add(SL, quad(p(a, 0), p(e, 0), p(e, 1), p(a, 1))); } b.box(LD, 6.6, 0.3, 9.8, X, Y + 55.9, Z); for (const x of [-3.1, 3.1]) for (const z of [-4.6, 4.6]) finial(X + x, Y + 56, Z + z, 3.2); for (let x = -3; x <= 3; x += 0.5) b.box(IR, 0.06, 0.7, 0.06, X + x, Y + 56.2, Z + 4.7); for (const k of [-2.6, 2.6]) { b.box(LD, 1.8, 2.6, 3, X + k, Y + 46.6, Z + 7); panel(b, sashes[1], 1.1, 2, X + k, Y + 46.8, Z + 8.52); mergeCone(LD, 1.5, 2.6, X + k, Y + 49.2, Z + 7, 4, Math.PI / 4); } for (const z of [-3, 3]) chimney(X + 5.4, Y + 45, Z + z, Math.PI / 2, 11, 4); chimney(X - 5.4, Y + 45, Z - 2, Math.PI / 2, 11, 4); }
  }
  // ---- the curved wing, the entrance block on Euston Road and the range along Midland Road
  { const arc = rowsOf(11, (i) => { const a = i / 10 * 1.5; return [-131.2 + 15.2 * Math.pow(Math.sin(a), 1), 39.6 - 25.2 * (1 - Math.cos(a)) / (1 - Math.cos(1.5))]; });
    wing(arc, FY - 1, 15);
    const X = -139.5, Z = 38, w = 17, d = 15, Y = 1.6; b.box(RB, w, 28.4, d, X, 0, Z); for (const [y, h, m] of [[8, 0.5, ST], [15.2, 0.45, ST], [21, 0.4, ST], [26.6, 1.2, FZ], [27.8, 0.6, ST]]) b.box(m, w + 0.6, h, d + 0.6, X, y, Z);
    for (const k of [-1, 0, 1]) { gw('A', 3.6, 6.2, X + k * 4.6, Y, Z + d / 2, 0); gw('B', 3.4, 5.8, X + k * 4.6, 9, Z + d / 2, 0); gw('C', 3.2, 4.8, X + k * 4.6, 15.9, Z + d / 2, 0); gw('D', 3.4, 4.6, X + k * 4.6, 21.6, Z + d / 2, 0); }
    for (const k of [-1, 0, 1]) { gw('B', 3.4, 5.8, X - w / 2, 9, Z + k * 4.6, -Math.PI / 2); gw('C', 3.2, 4.8, X - w / 2, 15.9, Z + k * 4.6, -Math.PI / 2); gw('D', 3.4, 4.6, X - w / 2, 21.6, Z + k * 4.6, -Math.PI / 2); gw('A', 3.4, 6, X + w / 2, Y, Z + k * 4.6, Math.PI / 2); gw('B', 3.4, 5.8, X + w / 2, 9, Z + k * 4.6, Math.PI / 2); }
    { const s = new THREE.Shape(); s.moveTo(-w / 2 + 0.8, 0); s.lineTo(w / 2 - 0.8, 0); s.lineTo(4, 8.4); s.lineTo(-4, 8.4); s.closePath(); b.add(SL, new THREE.ExtrudeGeometry(s, { depth: d - 1.4, bevelEnabled: false }), X, 28.4, Z - d / 2 + 0.7); }
    stepGable(X, Z + d / 2 - 0.4, 0, 8.6, 28.2, 6); for (const s of [-1, 1]) turret(X + s * (w / 2 - 0.4), Z + d / 2 - 0.4, 1.3, 8, 33.5, 44); for (const s of [-1, 1]) chimney(X + s * 5, 30, Z - 4, 0, 10, 4);
    // the porte-cochère
    b.box(ST, 13.6, 0.7, 5.4, X, 7, Z + d / 2 + 2.6); b.box(FZ, 13.8, 0.8, 5.6, X, 7.7, Z + d / 2 + 2.6); for (const x of [-6.2, -2.1, 2.1, 6.2]) { b.cyl(GR, 0.42, 0.4, 5.4, X + x, 1.2, Z + d / 2 + 4.8, 10); b.box(ST, 1.2, 1.2, 1.2, X + x, 0, Z + d / 2 + 4.8); b.box(ST, 1.1, 0.7, 1.1, X + x, 6.4, Z + d / 2 + 4.8); }
    wing(rowsOf(18, (i) => [-124.6 - i * 1.32, -39 + i * 3.96]), 1.5, 13);
    b.box(RB, 1, 1, 1, -120, 0, -20);
    // the bedroom wing of 2011 beside the shed
    b.box(RB, 16, 29.8, 73, -92, 0, -73.5); b.box(LD, 14.5, 1.6, 71, -92, 29.8, -73.5); for (let z = -40; z > -108; z -= 4.2) for (const y of [2, 6.6, 11.2, 15.8, 20.4, 25]) panel(b, sashes[(z * -3 + y * 2 | 0) % 4], 1.6, 2.8, -100.03, y, z, -Math.PI / 2);
  }
  // ---- the clock tower at the east end: 76 m to the vane
  { const X = -2.6, Z = 11, S = 5, face = (f) => { for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; f(Math.sin(a), Math.cos(a), a); } };
    b.box(RB, 2 * S, 48, 2 * S, X, 0, Z); for (const dx of [-1, 1]) for (const dz of [-1, 1]) { b.box(RB, 1.7, 42.5, 1.7, X + dx * (S - 0.35), 0, Z + dz * (S - 0.35)); b.box(ST, 2.1, 0.8, 2.1, X + dx * (S - 0.35), 13.4, Z + dz * (S - 0.35)); mergeCone(ST, 1.1, 3.5, X + dx * (S + 0.1), 14.2, Z + dz * (S + 0.1), 4, Math.PI / 4); }
    const bd = (y, h, m, d) => b.box(m, 2 * S + d, h, 2 * S + d, X, y, Z); for (const y of [6, 13.6, 20, 26, 31.5]) bd(y, 0.4, ST, 0.5); bd(31.9, 1.1, FZ, 0.7); bd(33, 0.35, ST, 1.8); bd(42.2, 1, FZ, 0.8); bd(43.2, 0.5, ST, 1.6);
    face((nx, nz, a) => { const cx = Math.cos(a), sz = -Math.sin(a), at = (k, d) => [X + nx * (S + d) + cx * k, Z + nz * (S + d) + sz * k];
      rail(9.4, 1.0, at(0, 0.85)[0], 33.35, at(0, 0.85)[1], a); for (const k of [-1.75, 1.75]) { const [x, z] = at(k, 0); gw('B', 3.0, 8.4, x, 33.6, z, a); } for (let k = -4; k <= 4; k++) { const [x, z] = at(k * 1.15, 0.45); b.box(ST, 0.35, 0.8, 0.9, x, 42.4, z, a); b.box(ST, 0.35, 0.8, 0.9, x, 32.2, z, a); }
      for (const k of [-2.6, 2.6]) { const [x, z] = at(k, 0); gw('S', 1.7, 4.4, x, 26.6, z, a); gw('S', 1.7, 4.4, x, 20.7, z, a); gw('S', 1.7, 4.8, x, 14.4, z, a); } { const [x, z] = at(0, 0); gw('A', 5, 6.6, x, 6.4, z, a); }
      // the clock's gable: brick with stone copings, the white dial in its ring
      const s = new THREE.Shape(); s.moveTo(-3.9, 0); s.lineTo(3.9, 0); s.lineTo(3.9, 2.2); s.lineTo(0, 10.8); s.lineTo(-3.9, 2.2); s.closePath(); const e = new THREE.ExtrudeGeometry(s, { depth: 1.6, bevelEnabled: false }); e.translate(0, 0, S - 1.3); e.rotateY(a); b.add(RB, e, X, 43.7, Z); for (const sg of [-1, 1]) { const p0 = at(sg * 4.1, 0.1), p1 = at(0, 0.1); strut(b, ST, V3(p0[0], 45.8, p0[1]), V3(p1[0], 54.9, p1[1]), 0.3, 0.3, 6); } finial(at(0, 0.1)[0], 54.8, at(0, 0.1)[1], 1.5);
      const rg = new THREE.RingGeometry(2.15, 2.65, 44); rg.rotateY(a); b.add(ST, rg, at(0, 0.34)[0], 47.3, at(0, 0.34)[1]); railClock(g, SPS.dial ||= railDial('#f6f3ea', '#15151d'), 2.2, at(0, 0.33)[0], 47.3, at(0, 0.33)[1], a);
      { const c = new THREE.CircleGeometry(0.55, 16); c.rotateY(a); b.add(ST, c, at(0, 0.33)[0], 51.6, at(0, 0.33)[1]); } });
    // the two-storey oriel on the south and east faces
    for (const a of [0, Math.PI / 2]) { const x = X + Math.sin(a) * (S + 0.3), z = Z + Math.cos(a) * (S + 0.3); b.cyl(ST, 0.6, 2.4, 2.6, x, 12, z, 8, Math.PI / 8); b.cyl(RB, 2.2, 2.2, 13, x, 14.6, z, 8, Math.PI / 8); for (const y of [14.5, 20.6, 27.2]) b.cyl(ST, 2.45, 2.45, 0.55, x, y, z, 8, Math.PI / 8); for (const k of [-Math.PI / 4, 0, Math.PI / 4]) for (const y of [15.4, 21.5]) gw('S', 1.5, 5, x + Math.sin(a + k) * 2.05, y, z + Math.cos(a + k) * 2.05, a + k); mergeCone(ST, 2.5, 3.6, x, 27.7, z, 8, Math.PI / 8); }
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) { const x = X + dx * (S - 0.3), z = Z + dz * (S - 0.3); b.cyl(RB, 1.15, 1.1, 5.6, x, 43.7, z, 8); b.cyl(ST, 1.3, 1.3, 0.4, x, 49.2, z, 8); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; b.cyl(ST, 0.13, 0.13, 1.8, x + Math.cos(a) * 0.95, 49.6, z + Math.sin(a) * 0.95, 5); } b.cyl(ST, 1.3, 1.3, 0.35, x, 51.3, z, 8); for (let i = 0; i < 7; i++) b.cyl(i % 2 ? ST : RB, 1.05 * (1 - i / 7.3), 1.05 * (1 - (i + 1) / 7.3), 0.8, x, 51.6 + i * 0.8, z, 8); finial(x, 57, z, 1.2); }
    // slate spire, the open lead lantern, the upper spire and its vane
    { const c = new THREE.CylinderGeometry(1.75 * Math.SQRT2, 4.1 * Math.SQRT2, 13.4, 4, 1, true); c.rotateY(Math.PI / 4); b.add(SL, c, X, 47.8 + 6.7, Z); for (const dx of [-1, 1]) for (const dz of [-1, 1]) { strut(b, LD, V3(X + dx * 4.1, 47.8, Z + dz * 4.1), V3(X + dx * 1.75, 61.2, Z + dz * 1.75), 0.16); for (let i = 1; i < 9; i++) { const u = i / 9, r = 4.1 + (1.75 - 4.1) * u; b.box(LD, 0.4, 0.3, 0.4, X + dx * (r + 0.15), 47.8 + 13.4 * u, Z + dz * (r + 0.15), 0.78); } }
      b.box(LD, 4.1, 0.5, 4.1, X, 61.1, Z); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; for (const k of [-1.6, -0.53, 0.53]) b.cyl(LD, 0.16, 0.14, 3, X + Math.sin(a) * 1.6 + Math.cos(a) * k, 61.6, Z + Math.cos(a) * 1.6 - Math.sin(a) * k, 6); } b.box(M.dark, 2.2, 3, 2.2, X, 61.6, Z); b.box(LD, 4.3, 0.6, 4.3, X, 64.5, Z); mergeCone(LD, 2.6, 9.6, X, 65, Z, 4, Math.PI / 4); b.cyl(IR, 0.1, 0.05, 3, X, 73.4, Z, 6); b.box(M.gold, 1.5, 0.12, 0.06, X, 75.2, Z, 0.7); b.box(M.gold, 1.0, 0.08, 0.08, X, 74.5, Z); b.box(M.gold, 0.08, 0.08, 1.0, X, 74.5, Z); }
    n.box(lit(mix(P.text, P.yellow, 0.4), 1), 9.6, 0.08, 0.1, X, 43.75, Z + S + 0.75);
  }

  // ---- Barlow's shed: two arcs of 46.2 m that meet in a slight point, tighter towards the feet; 24 lattice ribs
  const prof = (d, k = 0) => { const s = Math.sign(d) || 1, a = Math.abs(d); return [s * a, a < 33.4 ? -8.5 + Math.sqrt(46.2 ** 2 - (a + 3.9) ** 2) - k : D + Math.sqrt(Math.max(0, 20.7 ** 2 - (a - 16.7) ** 2)) - k]; };
  const curve = (k) => { const p = []; for (let i = 0; i <= 48; i++) { const u = i / 48 * 2 - 1, s = Math.sign(u), a = Math.abs(u) * 1.0; let x, y, nx, ny; if (a > 0.74) { const t = (1 - a) / 0.26 * Math.acos(16.7 / 20.7); x = 16.7 + Math.cos(t) * 20.7; y = D + Math.sin(t) * 20.7; nx = Math.cos(t); ny = Math.sin(t); } else { x = a / 0.74 * 33.4; y = prof(x)[1]; nx = (x + 3.9) / 46.2; ny = (y + 8.5) / 46.2; } p.push([(s || 1) * (x - nx * k), y - ny * k]); } return p; };
  const CO = curve(0.35), CI = curve(2.15), CS = curve(0), CB = curve(0.22);
  { const rb = new Build(), rl = new Build(), P3 = ([x, y]) => V3(AXU + x, y, 0);
    for (let i = 0; i < 48; i++) { for (const C of [CO, CI]) { const a = P3(C[i]), c = P3(C[i + 1]), d = c.clone().sub(a), q = new THREE.BoxGeometry(d.length() + 0.05, 0.14, 0.5); q.rotateZ(Math.atan2(d.y, d.x)); rb.add(BL, q, (a.x + c.x) / 2, (a.y + c.y) / 2, 0); } strut(rb, BL, P3(CO[i]), P3(CI[i + 1]), 0.075, 0.075, 4); strut(rb, BL, P3(CI[i]), P3(CO[i + 1]), 0.075, 0.075, 4); if (i % 2 === 0) strut(rb, BL, P3(CO[i]), P3(CI[i]), 0.08, 0.08, 4); { const a = P3(CO[i]), c = P3(CO[i + 1]), d = c.clone().sub(a), q = new THREE.BoxGeometry(d.length() + 0.05, 0.28, 0.12); q.rotateZ(Math.atan2(d.y, d.x)); rl.add(BL, q, (a.x + c.x) / 2, (a.y + c.y) / 2, 0); } }
    const M4 = new THREE.Matrix4(), inst = (bd, zs) => { for (const [mat, list] of bd.by) { const im = new THREE.InstancedMesh(mergeGeometries(list), mat, zs.length); zs.forEach((z, i) => im.setMatrixAt(i, M4.makeTranslation(0, 0, z))); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); g.add(im); } };
    inst(rb, rowsOf(24, (i) => -(V0 + i * 8.94))); inst(rl, rowsOf(23 * 3, (i) => -(V0 + (Math.floor(i / 3) + (i % 3 + 1) / 4) * 8.94)));
    for (let i = 4; i <= 44; i += 4) for (const C of [CO, CI]) b.box(BL, 0.12, 0.3, V1 - V0, AXU + C[i][0], C[i][1] - 0.15, -(V0 + V1) / 2);
    for (let k = 0; k < 23; k++) for (let i = 4; i < 44; i += 4) strut(b, BL, V3(AXU + CO[i][0], CO[i][1] - 0.2, -(V0 + (k + (i % 8 ? 0 : 1)) * 8.94)), V3(AXU + CO[i + 4][0], CO[i + 4][1] - 0.2, -(V0 + (k + (i % 8 ? 1 : 0)) * 8.94)), 0.03, 0.03, 4);
    // the skin: ridge-and-furrow glass over the middle, slate outside and boards inside on the flanks
    const glassN = 183, st = (V1 - V0) / glassN, inG = (i) => Math.abs(CS[i][0]) < 21.6, pg = [], ug = [];
    const shell = (mat, C, f, bd) => { const p = []; for (let i = 0; i < 48; i++) if (f(i) && f(i + 1)) { const [x0, y0] = C[i], [x1, y1] = C[i + 1]; p.push(AXU + x0, y0, -V0, AXU + x1, y1, -V1, AXU + x1, y1, -V0, AXU + x0, y0, -V0, AXU + x0, y0, -V1, AXU + x1, y1, -V1); } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.computeVertexNormals(); bd.add(mat, q); };
    const first = CS.findIndex((_, i) => inG(i)), last = 48 - first; shell(SL, CS, (i) => i <= first || i > last - 1 && i >= last, b); shell(BD, CB, (i) => i <= first || i >= last, b);
    for (let j = 0; j < glassN; j++) for (let i = first; i < last; i++) { const h0 = j % 2 ? 0.42 : 0, h1 = j % 2 ? 0 : 0.42, z0 = -(V0 + j * st), z1 = -(V0 + (j + 1) * st), [x0, y0] = CS[i], [x1, y1] = CS[i + 1], v0 = i * 0.45, v1 = (i + 1) * 0.45; pg.push(AXU + x0, y0 + h0, z0, AXU + x1, y1 + h0, z0, AXU + x1, y1 + h1, z1, AXU + x0, y0 + h0, z0, AXU + x1, y1 + h1, z1, AXU + x0, y0 + h1, z1); ug.push(0, v0, 0, v1, 0.5, v1, 0, v0, 0.5, v1, 0.5, v0); }
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pg, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(ug, 2)); q.computeVertexNormals(); n.add(KXS.glaze, q);
    for (const s of [-1, 1]) { b.box(BL, 0.5, 0.15, V1 - V0, AXU + s * 21.4, prof(21.4)[1] - 0.2, -(V0 + V1) / 2); }
    // the glazed screens: a grid above a deep lattice girder, a scalloped white barge with finials outside
    const GY = D + 11.6, scr = (z, out) => { for (let x = -34.5; x <= 34.6; x += 2.65) { const t = prof(x)[1] - 0.4; if (t > GY + 1) b.box(BL, Math.round(x / 2.65 + 13) % 2 ? 0.34 : 0.14, t - GY - 1, 0.35, AXU + x, GY + 1, z); } for (let y = GY + 1; y < 37; y += 1.03) { const k = Math.round((y - GY - 1) / 1.03); let w = 0; while (w < 37 && prof(w)[1] - 0.4 > y) w += 0.1; b.box(BL, 2 * w, k % 6 === 4 ? 0.36 : 0.07, k % 6 === 4 ? 0.4 : 0.1, AXU, y, z); }
      const s = new THREE.Shape(); CS.filter(([, y]) => y > GY).forEach(([x, y], i) => (i ? s.lineTo(x, y - 0.3) : s.moveTo(x, y - 0.3))); s.closePath(); n.add(KXS.glass, new THREE.ShapeGeometry(s), AXU, 0, z);
      b.box(BL, 70, 0.3, 0.7, AXU, GY - 0.6, z); b.box(BL, 70, 0.3, 0.7, AXU, GY + 0.9, z); for (let x = -34.5; x < 34; x += 1.5) { strut(b, BL, V3(AXU + x, GY - 0.4, z), V3(AXU + x + 1.5, GY + 1, z), 0.07, 0.07, 4); strut(b, BL, V3(AXU + x, GY + 1, z), V3(AXU + x + 1.5, GY - 0.4, z), 0.07, 0.07, 4); }
      for (let i = 0; i < 48; i++) { const [x0, y0] = CS[i], [x1, y1] = CS[i + 1], a = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0), e = new THREE.BoxGeometry(L + 0.05, 1.5, 0.35); e.rotateZ(a); b.add(WT, e, AXU + (x0 + x1) / 2, (y0 + y1) / 2 + 0.2, z + out * 0.5); const nx = -Math.sin(a) * (x1 > x0 ? 1 : -1), ny = Math.abs(Math.cos(a)); if (i % 2 === 0 && y0 > D + 3) { b.cyl(WT, 0.22, 0.12, 1.1, AXU + x0 + nx * 0.2, y0 + ny * 0.8, z + out * 0.5, 7); mergeCone(WT, 0.24, 0.5, AXU + x0 + nx * 0.2, y0 + ny * 0.8 + 1.1, z + out * 0.5, 7); } } };
    scr(-V0, 1); scr(-V1, -1);
    // Dent's great clock on the axis, 5.5 m across, gilt numerals; Tracey Emin's neon in front of the screen
    const dial = railDial(hex(mix(P.text, P.yellow, 0.25)), hex(mix(P.yellow, P.peach, 0.5).lerp(P.crust, 0.35)), '600 46px Georgia, serif', false); live.dayGlow.push([dial, 0.3]); const cy = D + 19, tr = new THREE.TorusGeometry(2.8, 0.2, 8, 48); b.add(M.gold, tr, AXU, cy, -V0 - 0.75); { const c = new THREE.CylinderGeometry(2.9, 2.9, 0.4, 40); c.rotateX(Math.PI / 2); b.add(M.dark, c, AXU, cy, -V0 - 0.5); } railClock(g, dial, 2.75, AXU, cy, -V0 - 0.76, Math.PI);
    const neon = canvasTex(2048, 200, (c, w, h) => { c.clearRect(0, 0, w, h); c.font = 'italic 150px "Segoe Script", "Brush Script MT", cursive'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = '#ff6fc8'; c.shadowBlur = 26; c.fillStyle = '#ff9fdc'; for (let i = 0; i < 2; i++) c.fillText('I want my time with you', w / 2, h / 2, w - 60); });
    panel(n, new THREE.MeshBasicMaterial({ map: neon, transparent: true, depthWrite: false, side: THREE.DoubleSide }), 20, 1.95, AXU, D + 13.4, -V0 - 1.6, Math.PI);
  }
  // the side walls inside: striped pointed arches between the ribs' feet; platforms' light booms
  for (const s of [-1, 1]) { const x = AXU + s * 37.0; b.box(RI2, 0.3, 8.8, V1 - V0, x + s * 0.3, D, -(V0 + V1) / 2); for (let i = 0; i < 23; i++) for (const k of [0.27, 0.73]) gw('S', 2.9, 6.6, x + s * 0.1, D + 0.6, -(V0 + (i + k) * 8.94), -s * Math.PI / 2, n); b.box(ST, 0.45, 0.35, V1 - V0, x + s * 0.2, D + 7.9, -(V0 + V1) / 2); }
  for (const x of [-41.5, -26.6, -11.4]) { for (let v = 60; v < 440; v += 15) b.cyl(M.steel, 0.12, 0.1, 3.2, x, D, -v, 8); b.box(M.steel, 0.5, 0.18, 380, x, D + 3.2, -250); n.box(lampM, 0.3, 0.05, 378, x, D + 3.16, -250); }
  // ---- the range along Pancras Road: shops in arches below, pointed windows above, a lean-to of slate with stacks
  { const X = 3.2, v0 = 6, v1 = 213, H = 11.7, w = (v1 - v0) / 45; b.box(RB, 6.2, H, v1 - v0, X - 3.1, 0, -(v0 + v1) / 2); { const q = quad([X + 0.3, H, -v0], [X + 0.3, H, -v1], [X - 6, H + 7, -v1], [X - 6, H + 7, -v0]); b.add(SL, q); }
    for (const [y, h, m, d] of [[5.6, 0.45, ST, 0.3], [6.3, 0.3, ST, 0.2], [H - 0.9, 0.8, FZ, 0.3], [H - 0.1, 0.4, ST, 0.6]]) b.box(m, d * 2, h, v1 - v0, X, y, -(v0 + v1) / 2);
    for (let i = 0; i < 45; i++) { const z = -(v0 + (i + 0.5) * w), q = new THREE.ShapeGeometry(archS(3.3, 4.6), 12), u = q.attributes.uv, p = q.attributes.position; for (let k = 0; k < p.count; k++) u.setXY(k, p.getX(k) / 8 + 0.3 + (i % 3) * 0.2, p.getY(k) / 4.7); q.rotateY(Math.PI / 2); n.add(shopM, q, X + 0.04, 0.05, z); for (let k = 0; k <= 8; k++) { const a = k / 8 * Math.PI, e = new THREE.BoxGeometry(0.3, 0.6, 0.55); e.rotateX(-a); e.translate(0.05, 2.95 + Math.sin(a) * 1.92, -Math.cos(a) * 1.92); b.add(k % 2 ? RB : ST, e, X, 0, z); } gw('S', 2.3, 4.0, X, 6.5, z, Math.PI / 2); if (i % 2) chimney(X - 1.5, H + 0.6, z - w / 2, Math.PI / 2, 5.2, 3); }
    b.box(RB, 5, 15, 170, -80.4, 0, -152 + 24); for (let v = 40; v < 210; v += 5) gw('S', 2.4, 4.4, -82.9, 8, -v, -Math.PI / 2); }
  // ---- the statue of the couple under the clock, Paul Day's Meeting Place: bronze on a round plinth
  { const Z = -(V0 + 13), st = new THREE.MeshStandardMaterial({ color: mix(P.maroon, P.s1, 0.5), roughness: 0.5 }), br = M.bronze; b.cyl(st, 2.9, 2.8, 0.7, AXU, D, Z, 32); b.cyl(br, 2.3, 2.2, 1.5, AXU, D + 0.7, Z, 32);
    for (const s of [-1, 1]) { const x = AXU + s * 0.55, y = D + 2.2, lean = -s * 0.09; const pts = s < 0 ? [[0.5, 0], [0.62, 0.2], [0.5, 1.4], [0.55, 2.6], [0.62, 3.6], [0.72, 4.6], [0.5, 5.2], [0.2, 5.5]] : [[0.3, 0], [0.42, 0.8], [0.75, 1.6], [0.66, 2.6], [0.45, 3.3], [0.56, 4.1], [0.46, 4.7], [0.18, 5]]; const q = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), 14); q.scale(1, 1, 0.75); q.rotateZ(lean); b.add(br, q, x, y, Z); const h = new THREE.SphereGeometry(0.42, 14, 10); h.scale(0.85, 1.15, 1); b.add(br, h, x - s * 0.34, y + (s < 0 ? 6.0 : 5.45), Z); const arm = (a, c) => strut(b, br, V3(x + a[0], y + a[1], Z + a[2]), V3(x + c[0], y + c[1], Z + c[2]), 0.19, 0.14, 8); arm([s * 0.45, s < 0 ? 4.8 : 4.3, 0.25], [-s * 0.4, s < 0 ? 4.0 : 4.6, 0.6]); arm([-s * 0.4, s < 0 ? 4.0 : 4.6, 0.6], [-s * 1.1, s < 0 ? 4.2 : 5.1, 0.35]); arm([s * 0.3, s < 0 ? 4.8 : 4.3, -0.3], [-s * 0.8, s < 0 ? 3.7 : 4.9, -0.5]); } }
  // buffers and platform masts
  { const rd = new THREE.MeshStandardMaterial({ color: mix(P.red, P.maroon, 0.25), roughness: 0.5 }); for (const x of [-46.9, -35.1, -32.8, -20.8, -19.0, -5.5]) { b.box(rd, 2.5, 0.5, 0.4, x, D - 0.25, -45.6); for (const d of [-0.85, 0.85]) { b.box(rd, 0.3, 1.3, 0.5, x + d, D - 1.2, -45.6); strut(b, rd, V3(x + d, D, -45.6), V3(x + d, D - 1.2, -47.4), 0.1); } }
    for (const [t, x] of [['5', -44], ['6', -38.5], ['7', -29], ['8', -24], ['9', -14.5], ['10', -9]]) { const m = navySP(t); b.cyl(M.steel, 0.28, 0.2, 4.6, x, D, -41, 10); b.box(M.steel, 3.4, 0.22, 0.5, x, D + 4.5, -41); for (const r of [0, Math.PI]) panel(n, m, 0.8, 1.2, x, D + 2.3, -41 + (r ? -0.3 : 0.3), r); } }
  function navySP(t) { const m = signMat(128, 192, hex(mix(P.blue, P.crust, 0.68)), [[t, 0.5, '700 100px Helvetica, Arial, sans-serif', hex(P.text)]], 0.9); live.dayGlow.push([m, 0.35]); return m; }

  // ---- the extension of 2007: a flat saw-tooth roof on four lines of trusses, glass below, open to the north
  { const X0 = -87, X1 = 24, v0 = V1 + 1.5, v1 = 445, Y = 17.6, t = 3.75, N = Math.floor((v1 - v0) / t), pr = [], pl = []; const X0at = (v) => (v < 228 ? -86 : -85.5 + (v - 228) * 0.0124), X1at = (v) => 21 + (v - 215) * 0.0256;
    for (let i = 0; i < N; i++) { const a = v0 + i * t, c = a + t, x0 = X0at(a), x1 = X1at(a), q = (A, B, C, E, o) => o.push(...A, ...B, ...C, ...A, ...C, ...E); q([x0, Y, -a], [x1, Y, -a], [x1, Y + 1.4, -(a + 1.7)], [x0, Y + 1.4, -(a + 1.7)], pr); q([x0, Y + 1.4, -(a + 1.7)], [x1, Y + 1.4, -(a + 1.7)], [x1, Y + 2, -(a + 3.3)], [x0, Y + 2, -(a + 3.3)], pr); q([x0, Y + 2, -(a + 3.3)], [x1, Y + 2, -(a + 3.3)], [x1, Y, -c], [x0, Y, -c], pl); }
    const mk = (p) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.computeVertexNormals(); return q; }, metal = boxMat({ color: mix(P.o2, P.text, 0.35), rough: 0.5, metal: 0.35, bump: 0, side: THREE.DoubleSide }); live.flood.push([metal, 0.2]); live.dayFlood.push([metal, 0.24]);
    b.add(metal, mk(pr)); const nl = lit(mix(P.text, P.sky, 0.4), 0.16); nl.side = THREE.DoubleSide; nl.color.copy(mix(P.sky, P.text, 0.4)); b.add(nl, mk(pl));
    for (const x of [-84, -46, -11.5, 21]) { b.box(WT, 0.7, 0.35, v1 - v0, x, Y + 2.0, -(v0 + v1) / 2); b.box(WT, 0.5, 0.35, v1 - v0, x, Y - 2.7, -(v0 + v1) / 2); b.box(WT, 0.5, 0.35, v1 - v0, x, Y - 0.2, -(v0 + v1) / 2); for (let v = v0; v < v1 - 3; v += 3.75) strut(b, WT, V3(x, Y - (Math.round((v - v0) / 3.75) % 2 ? 2.5 : 0), -v), V3(x, Y - (Math.round((v - v0) / 3.75) % 2 ? 0 : 2.5), -(v + 3.75)), 0.11, 0.11, 5); for (let v = v0 + 14; v < v1; v += 30) b.cyl(WT, 0.5, 0.42, Y - 2.6 - D, x, D, -v, 14); }
    b.box(WT, X1 - X0 + 1.5, 1.1, 0.8, -30.5, Y - 0.1, -v1); for (const [f, s] of [[X0at, -1], [X1at, 1]]) { const p = []; const A = v0, B = 440, y0 = D, q = quad([f(A) + s * 0.4, y0, -A], [f(B) + s * 0.4, y0, -B], [f(B) + s * 0.4, Y - 2, -B], [f(A) + s * 0.4, Y - 2, -A]); void p; n.add(KXS.cg, q); for (let v = A; v < B; v += 3.75) b.box(M.steel, 0.12, Y - 1 - D, 0.18, f(v) + s * 0.45, D, -v); for (const y of [D + 2.6, D + 5.2, Y - 1.8]) b.add(WT, quad([f(A) + s * 0.55, y, -A], [f(B) + s * 0.55, y, -B], [f(B) + s * 0.55, y + 0.25, -B], [f(A) + s * 0.55, y + 0.25, -A])); b.add(WT, quad([f(A) + s * 1.6, Y - 0.4, -A], [f(B) + s * 1.6, Y - 0.4, -B], [f(B) + s * 1.6, Y + 1.2, -B], [f(A) + s * 1.6, Y + 1.2, -A])); }
    // the roof over the platforms' far ends, and the glass entrance box on Pancras Road with its lettering
    for (let v = 218; v < 244; v += 6.4) b.box(WT, 0.7, 19.4, 0.7, 28.6, 0, -v); b.box(WT, 12, 0.7, 30, 24.8, 19.4, -230); { const m = lit(mix(P.text, P.sky, 0.3), 0.35); m.transparent = true; m.opacity = 0.42; m.color.copy(mix(P.teal, P.text, 0.4)); m.side = THREE.DoubleSide; const q = new THREE.PlaneGeometry(26, 19); q.rotateY(Math.PI / 2); n.add(m, q, 28, 9.7, -230.6); } for (let y = 3.2; y < 19; y += 3.1) b.box(M.steel, 0.14, 0.14, 26, 28, y, -230.6); for (let v = 218; v < 244; v += 2.13) b.box(M.steel, 0.12, 19, 0.12, 28, 0, -v);
    panel(n, (() => { const m = signMat(1024, 96, 'rgba(0,0,0,0)', [], 1, (q) => { q.clearRect(0, 0, 1024, 96); q.fillStyle = hex(P.text); q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '700 72px Georgia, serif'; q.fillText('St Pancras International', 512, 50); }); m.transparent = true; live.dayGlow.push([m, 0.6]); return m; })(), 17, 1.6, 28.4, 4.6, -230.6, Math.PI / 2);
    for (let v = v0 + 8; v < v1; v += 15) for (const x of [-65, -30, 4]) n.box(lampM, 1.8, 0.08, 0.4, x, Y - 0.4, -v);
  }
  b.done(g); for (const m of n.done(g, false)) m.renderOrder = m.material.transparent ? 2 : 0;
  CROWD.sp = crowd(g, [[-74, -5, -40, -14, D, 5], [-45, -38, -205, -48, D, 1.3], [-30, -23, -205, -48, D, 1.3], [-15, -9, -205, -48, D, 1.3], [-76, -50, -205, -48, D, 1.5], [-95, -10, 19, 32, FY, 1.6]], 230);
  { const c = SPS.at(-50, 40); SIGHTS.stpancras = { at: [c[0], c[2]], y: 25, h: 76 }; PLACES.stpancras = new THREE.Vector3(...SPS.at(-2.6, -11, 47)); PLACES.barlow = new THREE.Vector3(...SPS.at(AXU, V0, D + 19)); }
}
//</STPANCRAS>
//<NORTHERN>
// ---------------------------------------------------------------------------------------------- beside King's Cross, by hand
// Lewis Cubitt's Great Northern Hotel of 1854, the curved range between the two stations (outline from OpenStreetMap, the
// ridge about 25.5 m and the chimneys 29.4 m from Arup's section), and the dark ribbed pavilions on the square.
{
  const b = new Build(), n = new Build();
  const BR = boxMat({ map: tex('kx_stock'), tile: [1.7, 1.7], color: mix(P.yellow, P.text, 0.35).lerp(P.peach, 0.14).lerp(P.o0, 0.22), rough: 0.92, bump: 0.05 }); live.flood.push([BR, 0.24]);
  const CR = boxMat({ map: tex('ashlar'), tile: [3, 3], color: mix(P.text, P.yellow, 0.25).lerp(P.o2, 0.15), rough: 0.8 }); live.flood.push([CR, 0.4]);
  const SL = boxMat({ map: tex('spx_slate'), tile: [2.4, 2.4], color: mix(P.s2, P.blue, 0.18), rough: 0.7, side: THREE.DoubleSide });
  const slab = (bd, mat, pts, y0, y1) => { const e = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map((p) => new THREE.Vector2(...p))), { depth: y1 - y0, bevelEnabled: false }); e.rotateX(-Math.PI / 2); return bd.add(mat, e, 0, y0, 0); };
  const along = (L, N) => { const c = [0]; for (let i = 1; i < L.length; i++) c.push(c[i - 1] + Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1])); return rowsOf(N + 1, (k) => { const s = c[c.length - 1] * k / N; let i = 1; while (i < L.length - 1 && c[i] < s) i++; const u = (s - c[i - 1]) / (c[i] - c[i - 1]); return [L[i - 1][0] + (L[i][0] - L[i - 1][0]) * u, L[i - 1][1] + (L[i][1] - L[i - 1][1]) * u]; }); };
  // faces: walk a line of [s, t]; f(x, z, ry, w, i) at the middle of every bay, facing out (to the side `sg`)
  const bays = (L, sg, f) => { for (let i = 0; i + 1 < L.length; i++) { const [a, c] = [L[i], L[i + 1]], dx = c[0] - a[0], dz = -(c[1] - a[1]), w = Math.hypot(dx, dz), nx = -dz / w * sg, nz = dx / w * sg; f((a[0] + c[0]) / 2, -(a[1] + c[1]) / 2, Math.atan2(nx, nz), w, i, nx, nz); } };
  {
    const A = along([[-110.5, 46.1], [-109.4, 44.3], [-104.8, 37.8], [-101.4, 34.2], [-98.3, 31.2], [-94.3, 27.7], [-89.3, 24.4], [-86, 22.7], [-81.4, 20.7], [-70.7, 17.8]], 14);
    const B = along([[-123.9, 37.3], [-121.8, 34.4], [-116.9, 27.6], [-109.5, 19.4], [-97.8, 10.9], [-87.8, 5.9], [-79.7, 3.4], [-76.2, 2.4]], 18);
    const EV = 20.2, out = [...A, [-72.8, 11.1], ...[...B].reverse(), [-117, 41.8]], B14 = along(B, 14), mid = A.map((p, i) => [(p[0] + B14[i][0]) / 2, (p[1] + B14[i][1]) / 2]);
    slab(b, BR, out, 0, EV); slab(b, BR, out, EV, EV + 0.1);
    const face = (x, z, ry, w, i, nx, nz) => {
      const bx = (m, ww, h, d, y) => b.box(m, ww, h, d, x + nx * d / 2, y, z + nz * d / 2, ry);
      bx(CR, w + 0.1, 0.9, 0.16, 0); bx(CR, w + 0.1, 0.45, 0.35, 4.7); bx(CR, w + 0.12, 0.3, 0.22, 8.9); bx(CR, w + 0.15, 0.5, 0.55, EV - 0.5); bx(CR, w + 0.12, 0.35, 0.8, EV); for (let k = 0; k < 4; k++) { const o = ((k + 0.5) / 4 - 0.5) * w; b.box(CR, 0.18, 0.35, 0.45, x + nx * 0.22 + Math.cos(ry) * o, EV - 0.85, z + nz * 0.22 - Math.sin(ry) * o, ry); }
      if (w < 2.4) return;
      { bx(CR, 2.1, 3.5, 0.12, 0.9); panel(b, sashes[(i * 3 + 1) % 4], 1.5, 3.0, x + nx * 0.15, 1.1, z + nz * 0.15, ry); }
      for (const [y, h, k] of [[5.7, 2.7, 0], [9.7, 2.5, 1], [13.2, 2.2, 2], [16.5, 1.9, 3]]) { bx(CR, 1.6, 0.2, 0.25, y - 0.2); if (k < 2) { bx(CR, 1.55, h + 0.2, 0.08, y); bx(CR, 1.9, 0.25, 0.35, y + h + 0.2); } else bx(CR, 1.6, 0.35, 0.1, y + h); panel(b, sashes[(i * 5 + k * 3 + (i >> 1)) % 4], 1.2, h, x + nx * 0.12, y, z + nz * 0.12, ry); }
    };
    bays(A, -1, face); bays(B, 1, face); bays(along([[-70.7, 17.8], [-72.8, 11.1], [-76.2, 2.4]], 4), -1, face); bays(along([[-110.5, 46.1], [-117, 41.8], [-123.9, 37.3]], 4), 1, face);
    // the slate roof to a ridge on the curve's middle, hipped at both ends; stacks across it
    const lift = (p, y) => [p[0], y, -p[1]], rg = mid.map((p, i) => (i === 0 ? mid[1] : i === 14 ? mid[13] : p));
    for (let i = 0; i < 14; i++) { b.add(SL, quad(lift(A[i], EV + 0.3), lift(A[i + 1], EV + 0.3), lift(rg[i + 1], 25.5), lift(rg[i], 25.5))); b.add(SL, quad(lift(B14[i], EV + 0.3), lift(B14[i + 1], EV + 0.3), lift(rg[i + 1], 25.5), lift(rg[i], 25.5))); }
    b.add(SL, quad(lift(A[0], EV + 0.3), lift(B14[0], EV + 0.3), lift(rg[0], 25.5), lift(rg[0], 25.5))); b.add(SL, quad(lift(A[14], EV + 0.3), lift(B14[14], EV + 0.3), lift(rg[14], 25.5), lift(rg[14], 25.5)));
    for (let i = 2; i < 14; i += 2) { const [x, t] = rg[i], ry = Math.atan2(-(rg[i + 1 > 14 ? 14 : i + 1][1] - rg[i - 1][1]), rg[i + 1 > 14 ? 14 : i + 1][0] - rg[i - 1][0]) * -1 + Math.PI / 2; b.box(BR, 4.6, 6, 1.1, x, 22.8, -t, ry); b.box(CR, 4.9, 0.3, 1.4, x, 28.6, -t, ry); for (let k = -2; k <= 2; k++) b.cyl(BR, 0.19, 0.16, 0.8, x + Math.cos(ry) * k * 0.85, 28.9, -t - Math.sin(ry) * k * 0.85, 8); }
    const sg = signMat(1024, 96, hex(mix(P.crust, P.s0, 0.4)), [['GREAT NORTHERN HOTEL', 0.5, '600 58px Georgia, serif', hex(mix(P.yellow, P.text, 0.5))]], 0.9); bays([B[13], B[15]], 1, (x, z, ry, w, i, nx, nz) => panel(n, sg, 7.4, 0.7, x + nx * 0.75, 4.55, z + nz * 0.75, ry));
  }
  // the pavilions: dark drums behind close vertical fins, a lit line under the roof
  const DK = boxMat({ color: mix(P.s1, P.s2, 0.4), rough: 0.55, metal: 0.4, bump: 0 }), FI = boxMat({ color: mix(P.o0, P.mauve, 0.12), rough: 0.5, metal: 0.4, bump: 0 }); live.flood.push([DK, 0.1], [FI, 0.24]);
  const glow = lit(mix(P.text, P.yellow, 0.45), 0.9);
  const drum = (pts, h, dir, shops) => { const sg = -dir; slab(b, DK, pts, 0, h); let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    bays(along(pts, Math.round(len / 0.55)), sg, (x, z, ry, w, i, nx, nz) => { const open = shops && i % 8 > 1; b.box(FI, 0.1, open ? h - 3.1 : h + 0.25, 0.3, x + nx * 0.15, open ? 3.3 : 0, z + nz * 0.15, ry); n.box(glow, w, 0.07, 0.05, x + nx * 0.05, h - 0.35, z + nz * 0.05, ry); });
    if (shops) bays(along(pts, Math.round(len / 4.4)), sg, (x, z, ry, w, i, nx, nz) => { panel(n, shopM, w * 0.82, 2.9, x + nx * 0.6, 0.12, z + nz * 0.6, ry); b.box(FI, w + 0.3, 0.25, 1.5, x + nx * 0.4, 3.1, z + nz * 0.4, ry); }); };
  drum([[-75.6, -40.2], [-73.1, -39.7], [-71.5, -37.9], [-69.5, -33.6], [-69, -27.3], [-71.2, -22.5], [-74.4, -20.8], [-79.3, -21.3], [-82.3, -23.5], [-84, -27.1], [-83.6, -31.4], [-80.9, -36.3], [-78.2, -39.1], [-75.6, -40.2]], 6.6, -1, false);
  drum([[-17.8, -39.6], [-20.1, -39.4], [-22.3, -38.5], [-24.1, -36.9], [-25.3, -34.8], [-25.6, -32.5], [-25.2, -30.1], [-24, -28], [-22.2, -26.5], [-20, -25.6], [-17.5, -25.5], [-15.3, -26.2], [-13.4, -27.5], [-12.1, -29.4], [-11.4, -31.6], [-11.5, -33.8], [-12.2, -36], [-13.7, -37.8], [-15.6, -39], [-17.8, -39.6]], 6.4, 1, true);
  drum([[47.7, -51.1], [44.2, -45.9], [42.2, -43.5], [40.3, -42.6], [38.5, -42.4], [36.9, -42.9], [35.7, -43.6], [17.6, -56.1], [16, -57.6], [15, -60], [15.2, -63.1], [20.3, -70.3], [29.7, -63.8], [39, -57.2], [47.7, -51.1]], 3.9, -1, true);
  { // the way down to the Underground under its flat roof
    slab(b, FI, [[-25, -35.4], [-26.6, -36.6], [-24.8, -39.2], [-36.9, -47.9], [-33.4, -52.8], [-12.1, -38.2], [-13.7, -37.8], [-17.8, -39.6], [-22.3, -38.5]], 4.1, 4.45);
    slab(b, FI, [[-50.4, -52.7], [-44.6, -60.7], [-33.4, -52.8], [-39.2, -44.7]], 3.9, 4.3); slab(b, DK, [[-49.4, -52.9], [-44.4, -59.8], [-40.6, -57.1], [-45.6, -50.2]], 0, 3.9);
    for (const [s, t] of [[-34.6, -52.6], [-39.2, -46], [-35.8, -48.2], [-26, -39.6], [-24, -44.5], [-16, -40]]) b.cyl(FI, 0.13, 0.13, 4.1, s, 0, -t, 8);
    const rd = canvasTex(256, 208, (q, w, h) => { q.clearRect(0, 0, w, h); q.strokeStyle = hex(P.red); q.lineWidth = 30; q.beginPath(); q.arc(128, 104, 78, 0, 7); q.stroke(); q.fillStyle = hex(mix(P.blue, P.crust, 0.5)); q.fillRect(4, 80, 248, 48); q.fillStyle = hex(P.text); q.font = '700 26px Gill Sans, Gill Sans MT, sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText('UNDERGROUND', 128, 105, 232); });
    const rm = new THREE.MeshStandardMaterial({ map: rd, emissiveMap: rd, emissive: 0xffffff, emissiveIntensity: 0, alphaTest: 0.4, side: THREE.DoubleSide }); rm.userData.k = 0.9; live.windowMats.push(rm); live.dayGlow.push([rm, 0.2]); panel(n, rm, 2.1, 1.7, -36.3, 4.7, 51.2, 0.62);
    slab(b, DK, [[-27.5, -57.3], [-25.9, -59.9], [-19.4, -55.8], [-21.1, -53.2]], 0, 3); slab(b, FI, [[-27.9, -57.4], [-26, -60.4], [-19, -55.8], [-20.9, -52.7]], 3, 3.25); }
  // the canopy before the Western Range's end, the small lodge by the east tower
  slab(b, FI, [[-55.3, 7.4], [-55.4, -1.8], [-42.7, -2], [-42.6, 7.3]], 4.35, 4.65); for (const s of [-54.6, -49, -43.4]) { b.cyl(FI, 0.12, 0.12, 4.4, s, 0, 1.2, 8); n.box(glow, 0.4, 0.05, 0.4, s + 2.6, 4.32, -2.5); }
  slab(b, BR, [[24.8, 7], [27.1, 7], [27.2, 3.5], [21, 3.3], [20.9, 7]], 0, 3.1); slab(b, CR, [[24.8, 7.1], [27.3, 7.1], [27.4, 3.3], [20.8, 3.1], [20.7, 7.1]], 3.1, 3.4);
  b.done(KXS.g); n.done(KXS.g, false);
}
//</NORTHERN>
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
export function updateCity(t, ms, night, fog, off = 0) {
  updateTrains(ms, off, night);
  cityU.night.value = night; U.night.value = night; U.time.value = t;
  for (const m of live.lampMats) m.emissiveIntensity = 2.2 * night;
  for (const m of live.windowMats) m.emissiveIntensity = 0.9 * night * (m.userData.k || 1);
  for (const [m, k] of live.flood) m.userData.U.glow.value = k * night;   // floodlit stone
  updateStations(ms + off, night);
  for (const m of live.fadeByNight || []) m.opacity = 0.35 * night;         // glows that only exist after dark
  if (live.crown) live.crown.emissiveIntensity = 0.18 + 0.8 * night;
  if (live.nightU) live.nightU.value = night;
  // Trafalgar Square: St Martin's clock in London time, the Oslo tree from the first Thursday of December to 5 January
  if (live.stmClock || live.stpClock || live.xmasTree) {
    const v = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((p) => [p.type, +p.value || 0]));
    const mi = v.minute + v.second / 60, hr = (v.hour % 12) + mi / 60;
    for (const c of [...(live.stmClock || []), ...(live.stpClock || [])]) { c.m.rotation.z = -mi / 60 * Math.PI * 2; c.h.rotation.z = -hr / 12 * Math.PI * 2; }
    if (live.xmasTree) { const y = new Date(ms).getUTCFullYear(), d1 = new Date(Date.UTC(y, 11, 1)), thu = 1 + ((4 - d1.getUTCDay() + 7) % 7);
      live.xmasTree.visible = (v.month === 12 && v.day >= thu) || (v.month === 1 && v.day <= 5); }
  }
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
  if (live.b22red) live.b22red.opacity = night * (Math.sin(t * 2.2 + 1) > 0.2 ? 1 : 0.25);
  if (live.bgBeacon) live.bgBeacon.material.opacity = night * (Math.sin(t * 2.2) > 0.4 ? 1 : 0.1);
  return { eye: day, tide };
}
