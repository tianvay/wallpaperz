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
// a curtain wall: thin metal mullions every `mull` metres, an opaque spandrel band at each floor slab, reflective glass;
// at night the office floors glow evenly (brighter under the ceiling), whole office blocks of 6–12 m left dark here and
// there. Far off the grid fades to its mean instead of shimmering. opts: { mull, floor, mullCol, lit (share of offices on) }
function towerGlass(col, opts = {}) {
  const { mull = 1.5, floor = 4.2, lit = 0.8, mullCol = mix(P.text, P.o2, 0.3), fin = 0.07, hfin = 0 } = opts;   // fin: the mullions' share of a bay (vertical louvres: wide); hfin: horizontal brise-soleil blades per metre
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.18, metalness: 0.6 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.night = cityU.night; sh.uniforms.mullCol = { value: mullCol };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW2; varying vec3 vN2;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW2 = (modelMatrix * vec4(position, 1.0)).xyz; vN2 = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW2; varying vec3 vN2; uniform float night; uniform vec3 mullCol;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float side = step(abs(vN2.y), 0.7);
        vec2 g = vec2(abs(vN2.x) > abs(vN2.z) ? vW2.z : vW2.x, vW2.y) / vec2(${mull.toFixed(2)}, ${floor.toFixed(2)});
        vec2 f = fract(g), id = floor(g), fw = fwidth(g), aa = clamp(1.0 - fw * 2.5, 0.0, 1.0);
        // the spandrel at the floor slab (0.9 m of the floor's height) and the mullions, both faded out far off
        float sp = 0.9 / ${floor.toFixed(2)};
        float slab = mix(sp, smoothstep(0.0, fw.y, f.y) * (1.0 - smoothstep(sp - fw.y, sp, f.y)), aa.y);
        float mu = mix(${fin.toFixed(2)}, 1.0 - smoothstep(${(fin / 2).toFixed(3)}, ${(fin / 2).toFixed(3)} + 0.03 + fw.x, min(f.x, 1.0 - f.x)), aa.x);
        ${hfin ? `{ float hb = vW2.y * ${hfin.toFixed(2)}, hw = fwidth(hb); float bl = mix(0.3, 1.0 - smoothstep(0.0, 0.3 + hw, abs(fract(hb) - 0.5) * 2.0 - 0.4), clamp(1.0 - hw * 2.0, 0.0, 1.0)); mu = max(mu, bl * 0.8); }` : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45, slab * side);
        diffuseColor.rgb = mix(diffuseColor.rgb, mullCol, mu * ${fin > 0.2 ? '0.85' : '0.55'} * side);
        // the offices: blocks of 4–8 mullion bays per floor, most of them lit
        float blk = floor(id.x / (2.0 + 3.0 * step(0.5, fract(id.y * 0.37)))), h = fract(sin(dot(vec2(blk, id.y), vec2(12.9898, 78.233))) * 43758.5453);
        float on = mix(${lit.toFixed(2)}, mix(0.15, 1.0, step(1.0 - ${lit.toFixed(2)}, h)), aa.y) * (0.8 + 0.25 * fract(h * 7.3));
        float ceil_ = mix(0.75, 0.55 + 0.6 * smoothstep(sp, 1.0, f.y), aa.y);
        totalEmissiveRadiance += vec3(1.0, 0.9, 0.74) * on * ceil_ * (1.0 - slab) * (1.0 - mu * 0.8) * night * 0.26 * side; }`);
  };
  return m;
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
      b.box(portland, PIER + 0.6, 0.6, PL - PIER, cx, R - 1.6, 0); for (const sz of [-1, 1]) b.cyl(portland, PIER / 2 + 0.3, PIER / 2 + 0.3, 0.6, cx, R - 1.6, sz * (PL - PIER) / 2, 24);
      b.box(granite, PIER - 0.6, 1.2, PL - PIER - 2, cx, R - 1.0, 0);   // the deck of the pier round the tower (footways)
    }
    // ---- the main towers
    for (const cx of T) {
      archWall(granite, cx, TX, TZ, R - 1, R + 13.5, 15, 12.5);
      b.box(granite, TX, 44 - 13.5, TZ, cx, R + 13.5, 0);
      for (const y of [5.5, 13.5, 21.5, 30.5, 41]) b.box(portland, TX + 0.5, 0.6, TZ + 0.5, cx, R + y, 0);   // the string courses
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
        b.box(granite, 3.4, R + 14 - (R - 6), 3.4, x, R - 6, z); b.box(portland, 3.8, 0.5, 3.8, x, R + 14, z);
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
        for (let x = x0; x <= x1 + 0.01; x += 6.0) b.box(sky, 0.4, WD - 1.35, 0.3, x, WY + 0.75, z);
        b.box(sky, len, 0.25, 0.3, xm, WY + 1.1, z);
      }
      const gl = new THREE.BoxGeometry(len, WD - 2.4, 2.9); gl.translate(xm, WY + 0.8 + (WD - 2.4) / 2, zc); b.add(M.window, gl);
      for (let x = x0 + 3; x < x1 - 1; x += 6) b.add(M.gold, new THREE.SphereGeometry(0.22, 8, 6), x, WY - 0.95, zc + sz * 1.7);   // gilded bosses under the girder
      b.box(M.gold, 0.25, 1.8, 1.4, xm, WY + 1.4, zc + sz * 1.9); b.box(M.gold, 0.25, 0.6, 1.7, xm, WY + 3.3, zc + sz * 1.9);   // the City's arms with the crown at mid-span
    }
    // the ties between the walkways' top beams (they carry the chains' pull across the opening)
    for (const sz of [-1, 1]) for (const fz of [-1, 1]) b.box(sky, x1 - x0, 0.3, 0.3, (x0 + x1) / 2, WY + WD - 0.3, sz * WZ + fz * 1.2);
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
    const glassN = towerGlass(mix(P.s1, P.teal, 0.25).lerp(P.text, 0.12), { mull: 1.5, floor: 3.85, lit: 0.85 });
    const glassS = towerGlass(mix(P.s1, P.teal, 0.25).lerp(P.text, 0.12), { mull: 1.5, floor: 3.85, lit: 0.85, hfin: 8 / 3.85, mullCol: mix(P.text, P.o2, 0.15) });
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

// Tate Modern: Giles Gilbert Scott's Bankside Power Station (1947–1963), a gallery since 2000. The brick hall, the
// chimney of 99 m in the middle of the river front, the glass light beam along the roof; behind it the Switch House
// (Herzog & de Meuron, 2016), a twisted brick pyramid of 64.5 m.
{
  const L = LM['Tate Modern'];
  if (L) {
    // the map has the whole site as one outline: the power station along the river (north), the Switch House behind it
    const { g, len, wid: site } = siteGroup(L, true), b = new Build(), H = 36, beam = lit(mix(P.yellow, P.peach, 0.3).lerp(P.o1, 0.35), 0.28);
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
// the two restaurants by Piccadilly Circus: their buildings stay as the map has them; the HUD outlines them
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
  for (const [m, k] of live.flood) m.userData.U.glow.value = k * night;   // floodlit stone
  if (live.crown) live.crown.emissiveIntensity = 0.18 + 0.8 * night;
  if (live.nightU) live.nightU.value = night;
  // Trafalgar Square: St Martin's clock in London time, the Oslo tree from the first Thursday of December to 5 January
  if (live.stmClock || live.xmasTree) {
    const v = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((p) => [p.type, +p.value || 0]));
    const mi = v.minute + v.second / 60, hr = (v.hour % 12) + mi / 60;
    for (const c of live.stmClock || []) { c.m.rotation.z = -mi / 60 * Math.PI * 2; c.h.rotation.z = -hr / 12 * Math.PI * 2; }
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
  if (live.bgBeacon) live.bgBeacon.material.opacity = night * (Math.sin(t * 2.2) > 0.4 ? 1 : 0.1);
  return { eye: day, tide };
}
