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
export const live = { lampMats: [], windowMats: [], eye: null, traffic: null, routes: null, boats: [], water: null, flag: null };
export const PLACES = {};   // anchors for the HUD and the camera (Westminster frame)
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
          float wet = smoothstep(-1.6, -2.6, vWp.y) * (0.75 + 0.25 * vn(vec3(p * 0.3, vWp.y * 2.0)));   // below the high-water mark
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
  const green = boxMat({ color: bridgeGreen, rough: 0.5, metal: 0.4, bump: 0 });
  const granite = boxMat({ map: tex('ashlar'), tile: [3.2, 3.2], color: mix(P.o2, P.text, 0.35).lerp(P.lav, 0.08), bump: 0.02 });
  const WATER = META.water, SPRING = WATER + 0.4, CROWN = -1.05, DECK = 0.28;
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
  const b = new Build(), stone = boxMat({ color: mix(P.o1, P.text, 0.3), rough: 0.9, bump: 0 });
  const red = boxMat({ color: mix(P.red, P.maroon, 0.4).lerp(P.s1, 0.35), rough: 0.5, metal: 0.3, bump: 0 });
  const white = new THREE.MeshStandardMaterial({ color: mix(P.text, P.o2, 0.2), roughness: 0.4, metalness: 0.3 });
  const steel = new THREE.MeshStandardMaterial({ color: mix(P.s1, P.o0, 0.5), roughness: 0.6, metalness: 0.5 });
  const concrete = boxMat({ color: mix(P.o0, P.o2, 0.5), rough: 0.95, bump: 0 });
  const WATER = META.water, done = new Set();
  for (const br of META.bridges) {
    if (br.k === 'westminster' || br.len < 100 || /Pier/.test(br.name)) continue;
    const key = br.name + Math.round(br.x / 60) + Math.round(br.z / 60); if (done.has(key)) continue; done.add(key);
    const g = new THREE.Group(); g.position.set(br.x, 0, br.z); g.rotation.y = br.ang; WEST.add(g);
    const L = br.len, kind = br.k;
    const W = { lambeth: 18, jubilee: 4.7, rail: 14, waterloo: 25, road: 20 }[kind] || 20;
    const nSpan = { lambeth: 5, jubilee: 6, rail: 9, waterloo: 5, road: 5 }[kind] || 5;
    const mat = kind === 'lambeth' ? red : kind === 'waterloo' ? concrete : kind === 'jubilee' ? white : kind === 'rail' ? steel : stone;
    const deckY = kind === 'jubilee' ? 2.2 : kind === 'rail' ? 1.8 : 0.4, thick = kind === 'waterloo' ? 2.4 : 1.4;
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
  // 22 Bishopsgate, the City's tallest tower (278 m): Gordon Ramsay's restaurants on its top floors, a band of warm light at night
  const BG = (META.landmarks || {})['22 Bishopsgate Tower'];
  if (BG) {
    const h = BG.h || 278, fl = h / ((BG.levels || 62) + 1.5), y0 = fl * 58, y1 = fl * 61.5;
    PLACES.bishopsgate = new THREE.Vector3(BG.x, y1, BG.z);
    const bandMat = new THREE.MeshStandardMaterial({ color: P.crust, emissive: mix(P.peach, P.yellow, 0.4), emissiveIntensity: 0, roughness: 0.3 });
    live.windowMats.push(bandMat);
    const band = new THREE.Mesh(new THREE.BoxGeometry(BG.l + 0.6, y1 - y0, BG.w + 0.6), bandMat);
    band.position.set(BG.x, (y0 + y1) / 2, BG.z); band.rotation.y = BG.ang; WEST.add(band);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(3, 8, 6), new THREE.MeshBasicMaterial({ color: P.peach, transparent: true, opacity: 0 }));
    beacon.position.set(BG.x, h + 3, BG.z); WEST.add(beacon); live.bgBeacon = beacon;
  }
}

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
  const white = new THREE.MeshStandardMaterial({ color: mix(P.text, P.o2, 0.25), metalness: 0.55, roughness: 0.35 });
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
// a sightseeing boat and a Thames Clipper on the river, up and down along its middle
const BOAT_PATH = new THREE.CatmullRomCurve3([[150, 1252], [184, 648], [191, 43], [191, -494], [285, -857], [513, -1072], [849, -1193], [1252, -1246]]
  .map(([x, z]) => new THREE.Vector3(x, 0, z)));
{
  const winMat = new THREE.MeshStandardMaterial({ color: P.crust, roughness: 0.4, emissive: mix(P.yellow, P.peach, 0.45), emissiveIntensity: 0 });
  live.windowMats.push(winMat);
  for (const [len, w, kind] of [[32, 6, 0], [38, 8, 1], [26, 5.5, 0]]) {
    const b = new THREE.Group(), hullM = new THREE.MeshStandardMaterial({ color: kind ? mix(P.blue, P.s1, 0.4) : mix(P.text, P.o1, 0.3), roughness: 0.5 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(w, 2, len), hullM); hull.position.y = 1; b.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(w / 2, 5, 4, 1), hullM); bow.rotation.x = Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.scale.set(1, 1, 0.5); bow.position.set(0, 1, -len / 2 - 2.2); b.add(bow);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(w - 1, 2.2, len * 0.7), winMat); cabin.position.y = 3.1; b.add(cabin);
    const roofB = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 0.3, len * 0.72), hullM); roofB.position.y = 4.3; b.add(roofB);
    b.traverse((o) => { o.castShadow = true; }); WEST.add(b); live.boats.push({ g: b, speed: kind ? 9 : 4, off: live.boats.length * 0.37 });
  }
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
  return { level, rising, next, measured: lt };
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
const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
const LED = [P.mauve, P.pink, P.red, P.peach, P.yellow, P.green, P.teal, P.sky, P.blue, P.lav];
export function updateCity(t, ms, night, fog) {
  cityU.night.value = night; U.night.value = night; U.time.value = t;
  for (const m of live.lampMats) m.emissiveIntensity = 2.2 * night;
  for (const m of live.windowMats) m.emissiveIntensity = 0.9 * night;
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
    q4.setFromAxisAngle(up, Math.atan2(-dz, dx));
    m4.compose(v3.set(x, 0, z), q4, one);
    if (c.bus) RT.buses.setMatrixAt(ib++, m4); else RT.cabs.setMatrixAt(ic++, m4);
    const half = c.bus ? 5.5 : 2.3, hy = c.bus ? 1.0 : 0.8;
    for (const sd of [-0.7, 0.7]) {
      m4.makeTranslation(x + dx * half - dz * sd, hy, z + dz * half + dx * sd); RT.heads.setMatrixAt(il, m4);
      m4.makeTranslation(x - dx * half - dz * sd, hy, z - dz * half + dx * sd); RT.tails.setMatrixAt(il, m4); il++;
    }
  }
  RT.buses.instanceMatrix.needsUpdate = RT.cabs.instanceMatrix.needsUpdate = RT.heads.instanceMatrix.needsUpdate = RT.tails.instanceMatrix.needsUpdate = true;
  headMat.opacity = 0.95 * night; tailMat.opacity = 0.9 * night;
  // boats along the river
  for (const bt of live.boats) {
    const len = BOAT_PATH.getLength(), u = ((ms / 1000 * bt.speed / len) + bt.off) % 2, f = u < 1 ? u : 2 - u;
    const p = BOAT_PATH.getPointAt(f), tg = BOAT_PATH.getTangentAt(f); if (u >= 1) tg.negate();
    const side = u < 1 ? 1 : -1;   // keep to the starboard side of the channel
    bt.g.position.x = p.x - tg.z * side * 25; bt.g.position.z = p.z + tg.x * side * 25;
    bt.g.rotation.y = Math.atan2(-tg.x, -tg.z);
  }
  // the flag
  if (live.flag) {
    const F = live.flag, pos = F.mesh.geometry.attributes.position, B = F.base;
    for (let i = 0; i < pos.count; i++) { const x = B[i * 3], k = x / 11; pos.array[i * 3 + 2] = Math.sin(x * 0.55 - t * 3.2) * 0.9 * k + Math.sin(x * 1.3 - t * 5.1) * 0.25 * k; pos.array[i * 3 + 1] = B[i * 3 + 1] - k * k * 0.6; }
    pos.needsUpdate = true; F.mesh.geometry.computeVertexNormals();
  }
  // the water
  const tide = tideNow(ms), wy = tide ? Math.min(-1.2, Math.max(-7.4, tide.level - 5.5)) : META.water;
  live.water.position.y += (wy - live.water.position.y) * 0.05;
  if (live.piers) live.piers.position.y = live.water.position.y - META.water;
  for (const bt of live.boats) bt.g.position.y = live.water.position.y - 0.3;
  const w = live.water.material.uniforms; w.time.value = t; w.fogColor.value.copy(fog.color); w.fogDensity.value = fog.density;
  live.shardLight.material.opacity = night * (Math.sin(t * 3) > 0.3 ? 1 : 0.15);
  if (live.bgBeacon) live.bgBeacon.material.opacity = night * (0.5 + 0.5 * Math.sin(t * 1.3));
  return { eye: day, tide };
}
