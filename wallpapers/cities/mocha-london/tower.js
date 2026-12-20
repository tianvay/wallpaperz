// tower.js: the Elizabeth Tower, part by part, each part its own group so it can float out in the exploded view.
// 1 unit = 1 m; the tower stands on the origin, its faces looking north (-z), east (+x), south (+z) and west (-x).
// Layout (heights above the ground): plinth and shaft 0–50, clock stage 50–65 with the dial centres at 55,
// gables 65–68, belfry 68–77, iron roof 77–86, Ayrton Light lantern 86–90, spire to 96.
import { THREE, mergeGeometries, P, mix, makeRng, GLSL_NOISE } from './base.js';

// ---------------------------------------------------------------------------------------------- textures
const loader = new THREE.TextureLoader();
export function tex(name, rep = true) {
  const t = loader.load(`tex/${name}.jpg`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const TX = { facade: tex('facade'), ashlar: tex('ashlar'), roof: tex('roof'), frame: tex('dialframe', false) };

// box-mapped material: the texture is laid on by the surface direction in the part's own frame, so merged boxes,
// arches and pyramids all get stone without UV work. tile: metres covered by one copy of the texture.
// ---------------------------------------------------------------------------------------------- surface patterns
// what the hand-built sights are made of, drawn in metres on the part's own surface (so no UVs are needed): standing
// seams and verdigris on copper, riveted plates and rust runs on painted steel, burnished and matt gilding, patina on
// bronze, formwork and tie holes on concrete, rolls on lead, boards on wood. col2: the second colour (verdigris dark,
// rust, grime, patina). Fine lines fade out where they would be thinner than a pixel.
const PAT = {
  copper: `{ vec2 u = boxUV() * tile; float aa = 1.0 - smoothstep(0.05, 0.25, max(fwidth(u.x), fwidth(u.y)));
    float seam = smoothstep(0.42, 0.5, abs(fract(u.x / 0.6) - 0.5)) * aa;
    float m = fb(vBP * vec3(0.7, 0.3, 0.7)), st = vn(vec3(vBP.x * 2.2, vBP.y * 0.12, vBP.z * 2.2));
    float k = clamp(smoothstep(0.38, 0.72, m) * 0.75 + 0.35 * st - 0.15, 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb * 1.08, col2, k * 0.7) * (1.0 - 0.22 * seam); RF = 0.8 + 0.45 * m; }`,
  paint: `{ vec2 u = boxUV() * tile; vec2 fw = fwidth(u); float aa = 1.0 - smoothstep(0.04, 0.2, max(fw.x, fw.y));
    vec2 c = fract(u / vec2(1.8, 1.1)), d = min(c, 1.0 - c) * vec2(1.8, 1.1);
    float seam = (1.0 - smoothstep(0.0, 0.03 + fw.x, min(d.x, d.y))) * aa;
    vec2 r = fract(u / 0.16) - 0.5; float riv = (1.0 - smoothstep(0.18, 0.32, length(r))) * (1.0 - smoothstep(0.05, 0.1, min(d.x, d.y))) * aa;
    float st = vn(vec3(vBP.x * 3.0, vBP.y * 0.18, vBP.z * 3.0)), m = fb(vBP * 0.5);
    diffuseColor.rgb *= (1.0 - 0.2 * seam) * (1.0 + 0.25 * riv) * (0.88 + 0.16 * m) * (1.0 - 0.15 * smoothstep(0.55, 0.85, st));
    diffuseColor.rgb = mix(diffuseColor.rgb, col2, 0.35 * smoothstep(0.7, 0.9, st) * smoothstep(0.5, 0.75, m));
    RF = 0.85 + 0.35 * m + 0.2 * seam; }`,
  gilt: `{ float m = fb(vBP * 2.2), b = vn(vBP * 6.0);
    diffuseColor.rgb *= 0.86 + 0.26 * m;
    diffuseColor.rgb = mix(diffuseColor.rgb, col2, 0.35 * smoothstep(0.6, 0.85, vn(vec3(vBP.x * 1.4, vBP.y * 0.35, vBP.z * 1.4))));
    RF = 0.55 + 0.9 * b * m; }`,
  bronze: `{ float m = fb(vBP * 1.4), st = vn(vec3(vBP.x * 2.6, vBP.y * 0.3, vBP.z * 2.6));
    diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.3 * m), col2, smoothstep(0.45, 0.85, 0.6 * st + 0.5 * m) * 0.7); RF = 0.8 + 0.6 * m; }`,
  metal: `{ float m = fb(vBP * 0.9); diffuseColor.rgb *= 0.85 + 0.3 * m; RF = 0.75 + 0.5 * m; }`,
  concrete: `{ vec2 u = boxUV() * tile; vec2 fw = fwidth(u); float aa = 1.0 - smoothstep(0.05, 0.25, max(fw.x, fw.y));
    vec2 c = fract(u / vec2(2.4, 1.2)), d = min(c, 1.0 - c) * vec2(2.4, 1.2);
    float seam = (1.0 - smoothstep(0.0, 0.015 + fw.x, min(d.x, d.y))) * aa;
    vec2 h = fract(u / 0.6) - 0.5, hc = floor(u / 0.6);
    float tie = (1.0 - smoothstep(0.05, 0.09, length(h))) * step(0.5, mod(hc.x, 2.0)) * step(0.5, mod(hc.y, 2.0)) * aa;
    float m = fb(vBP * vec3(0.6, 0.9, 0.6)), st = vn(vec3(vBP.x * 2.0, vBP.y * 0.15, vBP.z * 2.0));
    diffuseColor.rgb *= (0.86 + 0.22 * m) * (1.0 - 0.15 * seam - 0.3 * tie) * (1.0 - 0.15 * smoothstep(0.6, 0.9, st)); }`,
  plaster: `{ float m = fb(vBP * 0.8), st = vn(vec3(vBP.x * 1.6, vBP.y * 0.2, vBP.z * 1.6));
    diffuseColor.rgb *= (0.9 + 0.16 * m) * (1.0 - 0.14 * smoothstep(0.55, 0.85, st)); }`,
  lead: `{ vec2 u = boxUV() * tile; float aa = 1.0 - smoothstep(0.05, 0.25, max(fwidth(u.x), fwidth(u.y)));
    float f = fract(u.x / 0.7), roll = smoothstep(0.88, 0.95, f) * (1.0 - smoothstep(0.96, 1.0, f));
    float m = fb(vBP * 1.1);
    diffuseColor.rgb *= (0.85 + 0.25 * m) * (1.0 + 0.35 * roll * aa);
    diffuseColor.rgb = mix(diffuseColor.rgb, col2, 0.3 * smoothstep(0.55, 0.8, vn(vec3(vBP.x * 2.0, vBP.y * 0.25, vBP.z * 2.0)))); RF = 0.8 + 0.4 * m; }`,
  wood: `{ vec2 u = boxUV() * tile; float aa = 1.0 - smoothstep(0.03, 0.15, max(fwidth(u.x), fwidth(u.y)));
    float bd = floor(u.x / 0.22), g = vn(vec3(u.x * 18.0, u.y * 0.8, bd));
    float j = smoothstep(0.44, 0.5, abs(fract(u.x / 0.22) - 0.5)) * aa;
    diffuseColor.rgb *= (0.82 + 0.3 * g * aa + 0.12 * fract(sin(bd * 12.9898) * 43758.5)) * (1.0 - 0.3 * j); }`,
  // Farrell's SIS Building: cream precast panels (1.5 m by half a storey of 3.75 m), a deep square window per 3 m bay
  precast: `{ vec2 u = boxUV() * tile; vec2 fw = fwidth(u); float aa = 1.0 - smoothstep(0.05, 0.25, max(fw.x, fw.y)), wall = step(abs(vBN.y), 0.5);
    vec2 c = fract(u / vec2(1.5, 1.875)), d = min(c, 1.0 - c) * vec2(1.5, 1.875);
    float j = (1.0 - smoothstep(0.0, 0.02 + fw.x, min(d.x, d.y))) * aa * wall;
    vec2 cell = floor(vec2(u.x / 3.0, vBP.y / 3.75)), f = vec2(fract(u.x / 3.0) * 3.0 - 1.5, vBP.y - cell.y * 3.75 - 1.95);
    float e = max(abs(f.x), abs(f.y)), up = step(3.0, vBP.y) * wall;
    float win = up * (1.0 - smoothstep(0.62, 0.66 + fw.x, e)), rev = up * (1.0 - smoothstep(0.78, 0.82 + fw.x, e)) - win;
    float m = fb(vBP * vec3(0.5, 0.8, 0.5));
    diffuseColor.rgb *= (0.9 + 0.15 * m) * (1.0 - 0.16 * j) * (1.0 - 0.45 * clamp(rev, 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, col2, win);
    float on = step(0.5, fract(sin(dot(cell + floor(vBP.xz * 0.05), vec2(12.9898, 78.233))) * 43758.5));
    WEM = win * on; RF = mix(1.0, 0.15, win); }`,
  // generated facade textures (tex/mi6_*.jpg): the windows are read from the picture itself (teal pixels), so they light at night
  texwin: `{ float wall = step(abs(vBN.y), 0.5); vec2 c = floor(boxUV() * vec2(4.0, 4.0));
    float win = wall * smoothstep(0.03, 0.1, (tx.g - tx.r)), on = step(0.55, fract(sin(dot(c + floor(vBP.xz * 0.02), vec2(12.9898, 78.233))) * 43758.5));
    diffuseColor.rgb = mix(diffuse * (0.85 + 0.1 * vn(vBP * 0.4)), diffuseColor.rgb, wall);   // roofs: plain stone, no windows
    WEM = win * on; RF = mix(1.0, 0.2, win); }`,
  texglass: `{ float fr = smoothstep(0.45, 0.6, dot(tx.rgb, vec3(0.33))), wall = step(abs(vBN.y), 0.5); RF = mix(0.25, 1.4, fr);
    vec2 q = boxUV() * vec2(14.0, 3.0), c = floor(q); float sy = fract(q.y);
    float on = step(0.86, fract(sin(dot(c + floor(vBP.xz * 0.02), vec2(12.9898, 78.233))) * 43758.5));
    WEM = wall * (1.0 - fr) * on * smoothstep(0.08, 0.2, sy) * (1.0 - smoothstep(0.7, 0.85, sy)) * 0.35; }`,   // a few office bays lit behind the green glass
  // its green curtain walls: dark mullions every 1.35 m, a fin every second one, a transom and the slab edge per storey
  curtain: `{ vec2 u = boxUV() * tile; vec2 fw = fwidth(u); float aa = 1.0 - smoothstep(0.05, 0.25, max(fw.x, fw.y)), wall = step(abs(vBN.y), 0.85);
    float bx = fract(u.x / 1.35), mul = (1.0 - smoothstep(0.0, 0.04 + fw.x / 1.35, min(bx, 1.0 - bx))) * aa;
    float b2 = fract(u.x / 2.7), fin = (1.0 - smoothstep(0.0, 0.025 + fw.x / 2.7, min(b2, 1.0 - b2))) * aa;
    float sy = fract(vBP.y / 3.75), tr = (1.0 - smoothstep(0.0, 0.02 + fw.y / 3.75, abs(sy - 0.78))) * aa;
    float sl = (1.0 - smoothstep(0.0, 0.05 + fw.y / 3.75, min(sy, 1.0 - sy))) * aa;
    float fr = wall * clamp(mul * 0.8 + fin + tr * 0.6 + sl, 0.0, 1.0), m = fb(vBP * vec3(0.3, 0.05, 0.3));
    diffuseColor.rgb = mix(diffuseColor.rgb * (0.8 + 0.4 * m), col2, fr);
    vec2 cell = floor(vec2(u.x / 1.35, vBP.y / 3.75));
    WEM = wall * (1.0 - fr) * step(0.62, fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5)) * step(0.12, sy) * 0.75;
    RF = mix(0.25, 1.6, fr); }`,
  // a dome of coloured glass (the Yenidze): leaded ribs and rings, each pane its own tint, lit from inside at night
  stained: `{ float ang = atan(vBP.z, vBP.x) / 6.2831853 * 32.0, ring = vBP.y / 1.1;
    vec2 fw = vec2(fwidth(ang), fwidth(ring)); float aa = 1.0 - smoothstep(0.25, 0.6, max(fw.x, fw.y));
    float rib = max(1.0 - smoothstep(0.0, 0.07 + fw.x, min(fract(ang), 1.0 - fract(ang))), 1.0 - smoothstep(0.0, 0.08 + fw.y, min(fract(ring), 1.0 - fract(ring)))) * aa;
    vec2 cl = floor(vec2(ang, ring)); float h = fract(sin(dot(cl, vec2(12.9898, 78.233))) * 43758.5);
    vec3 tint = h < 0.4 ? vec3(0.55, 0.72, 1.0) : h < 0.65 ? vec3(0.55, 0.95, 0.85) : h < 0.88 ? vec3(1.0, 0.85, 0.55) : vec3(1.0, 0.62, 0.6);
    diffuseColor.rgb = mix(diffuseColor.rgb * tint, col2, rib);
    WEM = (1.0 - rib) * (0.75 + 0.5 * h); EMT = tint; RF = mix(0.3, 1.0, rib); }`,
  thatch: `{ float g = vn(vec3(vBP.x * 9.0, vBP.y * 1.2, vBP.z * 9.0)), m = fb(vBP * 0.8);
    diffuseColor.rgb *= (0.75 + 0.35 * g) * (0.85 + 0.25 * m); RF = 1.0; }`,
};

export function boxMat({ map = null, tile = [4, 4], color = 0xffffff, rough = 0.85, metal = 0, bump = 0.035, emissive = null, side = THREE.FrontSide, pat = null, col2 = null } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side });
  if (emissive) { m.emissive = new THREE.Color(emissive); }
  if (map) m.map = map;
  const U = { tile: { value: new THREE.Vector2(...tile) }, glow: { value: 0 }, col2: { value: new THREE.Color(col2 ?? color) } };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP; varying vec3 vBN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position; vBN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vBP; varying vec3 vBN; uniform vec2 tile; uniform float glow; uniform vec3 col2; float RF = 1.0, WEM = 1.0; vec3 EMT = vec3(1.0); ${GLSL_NOISE}
      vec2 boxUV(){ vec3 a = abs(vBN);
        if (a.y > max(a.x, a.z) * 1.4) return vBP.xz / tile;
        return (a.x > a.z ? vec2(-vBP.z * sign(vBN.x), vBP.y) : vec2(vBP.x * sign(vBN.z), vBP.y)) / tile; }`)
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec2 bUV = boxUV();
          vec4 tx = texture2D(map, bUV, 1.6);   // a softer mip: the carving stays, but nothing finer than a pixel is left to sparkle
          diffuseColor.rgb *= mix(vec3(0.82), tx.rgb, 0.75) * 1.12;
        #endif
        diffuseColor.rgb *= 0.9 + 0.2 * vn(vBP * 0.35);                  // large soft variation, soot and wash
        diffuseColor.rgb *= 1.0 - 0.18 * smoothstep(0.55, 0.8, fb(vec3(vBP.x * 0.8, vBP.y * 0.06, vBP.z * 0.8)));
        ${pat ? PAT[pat] : ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor * RF, 0.04, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_MAP
        { vec2 bUV2 = boxUV(); float nearB = 1.0 - smoothstep(0.6, 2.0, length(fwidth(bUV2)) * 1024.0);
          float hh = dot(texture2D(map, bUV2, 1.0).rgb, vec3(0.3, 0.59, 0.11));
          vec2 dH = vec2(dFdx(hh), dFdy(hh)) * ${bump.toFixed(3)} * 20.0 * nearB;   // pixel bump only up close: from afar it is noise that crawls
          vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition), R1 = cross(sY, normal), R2 = cross(normal, sX);
          float det = dot(sX, R1); vec3 nb = abs(det) * normal - sign(det) * (dH.x * R1 + dH.y * R2);
          if (abs(det) > 1e-10 && dot(nb, nb) > 1e-20) normal = normalize(nb); }   // degenerate derivatives (edge pixels) would give NaN
        #endif`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= WEM * EMT;\n totalEmissiveRadiance += diffuseColor.rgb * glow * (0.75 + 0.25 * vn(vBP * 0.08));');   // floodlit at night
  };
  m.customProgramCacheKey = () => 'box' + (map ? 1 : 0) + bump + (pat || '');
  return m;
}

// a plain material whose textures are read one notch blurrier: fine ornament (dial bars, the frame's tracery) would
// otherwise shimmer as the camera glides, being only a pixel or two wide on screen
function softMaps(m, bias) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', `#ifdef USE_MAP\n diffuseColor *= texture2D(map, vMapUv, ${bias.toFixed(2)});\n#endif`)
      .replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP\n totalEmissiveRadiance *= texture2D(emissiveMap, vEmissiveMapUv, ${bias.toFixed(2)}).rgb;\n#endif`);
  };
  m.customProgramCacheKey = () => 'soft' + bias;
  return m;
}

// ---------------------------------------------------------------------------------------------- materials
export const M = {
  stone: boxMat({ map: TX.facade, tile: [6.4, 9.6], color: mix(P.text, P.rose, 0.45).lerp(P.yellow, 0.1), bump: 0.05 }),
  ashlar: boxMat({ map: TX.ashlar, tile: [4.5, 4.5], color: mix(P.text, P.rose, 0.45).lerp(P.yellow, 0.1), bump: 0.03 }),
  plain: boxMat({ color: mix(P.yellow, P.text, 0.5).lerp(P.o1, 0.3), rough: 0.9 }),
  roof: boxMat({ map: TX.roof, tile: [2.6, 2.6], color: mix(P.s0, P.blue, 0.25), rough: 0.55, metal: 0.4, bump: 0.03 }),
  gold: boxMat({ color: mix(P.yellow, P.peach, 0.35), metal: 1, rough: 0.32, bump: 0, pat: 'gilt', col2: mix(P.peach, P.s0, 0.55) }),
  iron: boxMat({ color: mix(P.crust, P.blue, 0.22), metal: 0.6, rough: 0.45, bump: 0, pat: 'metal' }),
  dark: new THREE.MeshStandardMaterial({ color: P.crust, roughness: 0.9 }),
  bronze: boxMat({ color: mix(P.peach, P.s1, 0.45).lerp(P.green, 0.08), metal: 0.95, rough: 0.38, bump: 0, pat: 'bronze', col2: mix(P.teal, P.green, 0.4).lerp(P.s1, 0.4) }),
  brass: new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.peach, 0.5).lerp(P.s2, 0.2), metalness: 1, roughness: 0.3 }),
  steel: boxMat({ color: mix(P.o1, P.blue, 0.15), metal: 0.9, rough: 0.35, bump: 0, pat: 'metal' }),
  window: new THREE.MeshStandardMaterial({ color: P.crust, roughness: 0.4, emissive: mix(P.yellow, P.peach, 0.4), emissiveIntensity: 0 }),
  lantern: new THREE.MeshStandardMaterial({ color: mix(P.text, P.yellow, 0.4), roughness: 0.2, emissive: mix(P.yellow, P.text, 0.3), emissiveIntensity: 0 }),
};
M.frame = boxMat({ color: 0xffffff, rough: 0.5, metal: 0.25, bump: 0.02 });

// ---------------------------------------------------------------------------------------------- helpers
// collect geometries per material, merge them into one mesh per material at the end
class Build {
  constructor() { this.by = new Map(); }
  add(mat, g, x = 0, y = 0, z = 0, ry = 0) {
    g = g.index ? g.toNonIndexed() : g;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (ry) g.rotateY(ry); g.translate(x, y, z);
    (this.by.get(mat) || this.by.set(mat, []).get(mat)).push(g);
    return g;
  }
  box(mat, w, h, d, x, y, z, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); return this.add(mat, g, x, y, z, ry); }
  done(group, shadows = true) {
    for (const [mat, list] of this.by) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = shadows; m.receiveShadow = true; group.add(m); }
    return group;
  }
}
const FACES = [0, Math.PI / 2, Math.PI, -Math.PI / 2];   // rotation about y: 0 = face looking south (+z), then east, north, west
const onFace = (ry, x, z) => [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];   // local (x across, z out) -> world xz

// a pinnacle: a slim square shaft with a pointed cap and a gilded finial
function pinnacle(b, x, y, z, h, w, gold = true) {
  b.box(M.ashlar, w, h * 0.55, w, x, y, z);
  const cap = new THREE.ConeGeometry(w * 0.72, h * 0.45, 4, 1); cap.rotateY(Math.PI / 4); cap.translate(0, h * 0.55 + h * 0.225, 0); b.add(M.plain, cap, x, y, z);
  if (gold) { const f = new THREE.SphereGeometry(w * 0.18, 8, 6); f.translate(0, h + w * 0.1, 0); b.add(M.gold, f, x, y, z); }
}
// a wall with pointed-arch openings, as an extruded shape (w wide, h high, n openings)
function archWall(w, h, n, ow, oh, springY, depth) {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.lineTo(-w / 2, 0);
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + (i + 0.5) * w / n, r = ow / 2, top = springY + oh;
    const p = new THREE.Path(); p.moveTo(cx - r, springY - oh * 0 - (springY - 0.9)); p.lineTo(cx + r, 0.9); p.lineTo(cx + r, springY);
    p.quadraticCurveTo(cx + r, springY + (top - springY) * 0.75, cx, top); p.quadraticCurveTo(cx - r, springY + (top - springY) * 0.75, cx - r, springY); p.lineTo(cx - r, 0.9);
    s.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 8 }); g.translate(0, 0, -depth / 2);
  return g;
}

// ---------------------------------------------------------------------------------------------- the clock dial (a canvas)
// Opal glass in a cast-iron tracery, Roman numerals and minute marks; a second canvas marks the glass so the dials
// can shine at night like the real ones, lit from behind.
function dialCanvas(lightMask) {
  const N = 2048, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d'), c = N / 2, R = N / 2 - 8;
  const IRON = lightMask ? '#000' : '#1b2238', GLASS = lightMask ? '#fff' : '#efe9dc', GOLD = lightMask ? '#000' : '#d9b46a';
  g.fillStyle = IRON; g.beginPath(); g.arc(c, c, R, 0, 7); g.fill();
  // glass panes: 12 sectors x rings, separated by iron bars
  g.save(); g.beginPath(); g.arc(c, c, R * 0.735, 0, 7); g.clip();
  g.fillStyle = GLASS; g.fillRect(0, 0, N, N);
  g.strokeStyle = IRON; g.lineCap = 'round';
  const rings = [0.17, 0.3, 0.44, 0.58, 0.7];
  g.lineWidth = 10; for (const r of rings) { g.beginPath(); g.arc(c, c, R * r, 0, 7); g.stroke(); }
  for (let k = 0; k < 60; k++) {   // radial bars: 60 out of the outer rings, 30 and 12 further in
    const a = k / 60 * Math.PI * 2, r0 = k % 5 === 0 ? 0.17 : k % 2 === 0 ? 0.3 : 0.44;
    g.lineWidth = k % 5 === 0 ? 12 : 7; g.beginPath(); g.moveTo(c + Math.sin(a) * R * r0, c - Math.cos(a) * R * r0); g.lineTo(c + Math.sin(a) * R * 0.74, c - Math.cos(a) * R * 0.74); g.stroke();
  }
  // gothic tracery: a pointed arch in each of the 12 inner sectors
  g.lineWidth = 6;
  for (let k = 0; k < 12; k++) {
    const a0 = k / 12 * Math.PI * 2, a1 = (k + 1) / 12 * Math.PI * 2, am = (a0 + a1) / 2, p = (a, r) => [c + Math.sin(a) * R * r, c - Math.cos(a) * R * r];
    g.beginPath(); g.moveTo(...p(a0, 0.18)); g.quadraticCurveTo(...p(a0 + 0.04, 0.26), ...p(am, 0.29)); g.quadraticCurveTo(...p(a1 - 0.04, 0.26), ...p(a1, 0.18)); g.stroke();
    g.beginPath(); const [qx, qy] = p(am, 0.235); g.arc(qx, qy, R * 0.022, 0, 7); g.stroke();
  }
  g.restore();
  // the centre boss
  g.fillStyle = IRON; g.beginPath(); g.arc(c, c, R * 0.17, 0, 7); g.fill();
  g.strokeStyle = GOLD; g.lineWidth = 8; g.beginPath(); g.arc(c, c, R * 0.12, 0, 7); g.stroke();
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; g.beginPath(); g.arc(c + Math.sin(a) * R * 0.075, c - Math.cos(a) * R * 0.075, R * 0.03, 0, 7); g.stroke(); }
  // chapter ring: gold rims, minute marks, Roman numerals (IIII as on the dials? Big Ben has IV)
  g.strokeStyle = GOLD; g.lineWidth = 14; for (const r of [0.75, 0.985]) { g.beginPath(); g.arc(c, c, R * r, 0, 7); g.stroke(); }
  g.lineWidth = 6; g.beginPath(); g.arc(c, c, R * 0.9, 0, 7); g.stroke();
  g.fillStyle = GOLD;
  for (let k = 0; k < 60; k++) {
    const a = k / 60 * Math.PI * 2, big = k % 5 === 0;
    g.save(); g.translate(c + Math.sin(a) * R * 0.943, c - Math.cos(a) * R * 0.943); g.rotate(a);
    if (big) g.fillRect(-9, -R * 0.04, 18, R * 0.08); else { g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill(); }
    g.restore();
  }
  const NUM = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  g.font = `600 ${Math.round(R * 0.105)}px "Times New Roman", Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2;
    g.save(); g.translate(c + Math.sin(a) * R * 0.825, c - Math.cos(a) * R * 0.825); g.rotate(a); g.scale(0.78, 1.25); g.fillText(NUM[k], 0, 0); g.restore();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = lightMask ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function inscriptionTexture() {
  const cv = document.createElement('canvas'); cv.width = 4096; cv.height = 192; const g = cv.getContext('2d');
  g.fillStyle = '#1b2238'; g.fillRect(0, 0, 4096, 192);
  g.strokeStyle = '#d9b46a'; g.lineWidth = 6; g.strokeRect(10, 10, 4076, 172);
  g.fillStyle = '#e2c27c'; g.font = '600 104px "Times New Roman", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('DOMINE SALVAM FAC REGINAM NOSTRAM VICTORIAM PRIMAM', 2048, 100);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// the hands: shaped plates (minute hand 4.2 m, hour hand 2.7 m), with a counterweight tail
function handShape(len, w, tail) {
  const s = new THREE.Shape();
  s.moveTo(0, -tail); s.lineTo(w * 0.9, -tail + 0.15); s.lineTo(w * 0.55, -0.1); s.lineTo(w * 0.5, len * 0.72);
  s.lineTo(w * 1.4, len * 0.8); s.lineTo(w * 0.3, len * 0.83); s.lineTo(0.03, len);
  s.lineTo(-0.03, len); s.lineTo(-w * 0.3, len * 0.83); s.lineTo(-w * 1.4, len * 0.8); s.lineTo(-w * 0.5, len * 0.72); s.lineTo(-w * 0.55, -0.1); s.lineTo(-w * 0.9, -tail + 0.15); s.lineTo(0, -tail);
  const ring = new THREE.Path(); ring.absarc(0, len * 0.4, w * 0.35, 0, Math.PI * 2, true); s.holes.push(ring);
  return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1 });
}

// ---------------------------------------------------------------------------------------------- bells
function bellGeometry(R, H) {
  const p = [[0, H], [0.42, H], [0.5, 0.97], [0.54, 0.86], [0.58, 0.62], [0.66, 0.4], [0.8, 0.2], [0.95, 0.07], [1, 0.02], [1, 0],
    [0.93, 0], [0.86, 0.07], [0.72, 0.2], [0.6, 0.4], [0.52, 0.62], [0.47, 0.86], [0.38, 0.93], [0, 0.93]]
    .map(([r, y], i) => new THREE.Vector2(r * R, (i === 0 || i === 1 ? 1 : y) * H));
  const g = new THREE.LatheGeometry(p, 48); g.computeVertexNormals();
  const crown = new THREE.TorusGeometry(R * 0.18, R * 0.05, 8, 16); crown.translate(0, H + R * 0.15, 0);
  return mergeGeometries([g.toNonIndexed(), crown.toNonIndexed()].map((x) => { for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv'].includes(k)) x.deleteAttribute(k); return x; }));
}

// ---------------------------------------------------------------------------------------------- gears for the movement
function gearGeometry(r, teeth, th, spokes = 4) {
  const s = new THREE.Shape(), d = Math.min(0.06, r * 0.12);
  for (let i = 0; i < teeth; i++) {
    const a = i / teeth * Math.PI * 2, da = Math.PI * 2 / teeth;
    const pts = [[a, r - d], [a + da * 0.2, r], [a + da * 0.5, r], [a + da * 0.7, r - d]];
    pts.forEach(([aa, rr], k) => { const x = Math.cos(aa) * rr, y = Math.sin(aa) * rr; i === 0 && k === 0 ? s.moveTo(x, y) : s.lineTo(x, y); });
  }
  s.closePath();
  if (r > 0.18) for (let k = 0; k < spokes; k++) {   // windows between the spokes
    const a0 = k / spokes * Math.PI * 2 + 0.25, a1 = (k + 1) / spokes * Math.PI * 2 - 0.25, h = new THREE.Path();
    h.absarc(0, 0, r * 0.78, a0, a1, false); h.absarc(0, 0, r * 0.28, a1, a0, true); h.closePath(); s.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: false, curveSegments: 4 }); g.translate(0, 0, -th / 2);
  const hub = new THREE.CylinderGeometry(r * 0.12 + 0.02, r * 0.12 + 0.02, th * 3, 12); hub.rotateX(Math.PI / 2);
  return mergeGeometries([g.toNonIndexed(), hub.toNonIndexed()].map((x) => { for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv'].includes(k)) x.deleteAttribute(k); return x; }));
}

// ---------------------------------------------------------------------------------------------- build
export const DIAL_Y = 55, DIAL_R = 3.5, BELL_Y = 69.2;
export function buildTower() {
  const parts = {}, mk = (id) => { const g = new THREE.Group(); g.name = id; parts[id] = g; return g; };
  const W = 12, H = W / 2;

  // ---- plinth and shaft
  {
    const b = new Build();
    b.box(M.ashlar, W + 1.6, 3, W + 1.6, 0, 0, 0);
    b.box(M.ashlar, W + 0.8, 1.2, W + 0.8, 0, 3, 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {   // corner buttresses, stepping back as they rise
      b.box(M.ashlar, 1.7, 46.25, 1.7, sx * (H - 0.5), 4, sz * (H - 0.5));   // tops clear of the shaft's top (z-fighting when exploded)
      for (let y = 10; y < 50; y += 10.5) { const c = new THREE.ConeGeometry(0.75, 1.4, 4); c.rotateY(Math.PI / 4); c.translate(0, 0.7, 0); b.add(M.plain, c, sx * (H + 0.3), y, sz * (H + 0.3)); }
    }
    const g = b.done(mk('schaft'));
    // The shaft is hollow, as the real one: four walls 1.3 m thick, each its own group standing on the plinth, so the
    // exploded view can lower the two walls facing the camera (scene.js) and show the inside. Each wall carries its
    // string courses and lancet windows; the corners are hidden in the buttresses.
    const T = 1.3, OUT = (W - 0.6) / 2, IN = OUT - T, walls = [];
    const winG = new THREE.BoxGeometry(0.62, 2.8, 0.2); winG.translate(0, 1.4, 0);
    for (const ry of FACES) {
      const wb = new Build(), wg = new THREE.Group(); wg.position.y = 4; g.add(wg);
      let [x, z] = onFace(ry, 0, OUT - T / 2); wb.box(M.stone, 2 * OUT - 1.6, 46, T, x, 0, z, ry);
      [x, z] = onFace(ry, 0, IN - 0.01); wb.box(M.plain, 2 * IN, 46, 0.02, x, 0, z, ry);   // the plastered inner face
      for (let y = 0; y < 46; y += 7.6) { [x, z] = onFace(ry, 0, (W + 0.35) / 2 - 0.3); wb.box(M.ashlar, W - 1.6, 0.45, 0.6, x, y, z, ry); }   // string courses
      // lancet windows: two tall narrow lights per face and storey, a few lit at night (stair, offices)
      for (let y = 2.4; y < 42; y += 7.6) for (const lx of [-1.6, 1.6]) {
        const [wx, wz] = onFace(ry, lx, H - 0.25); wb.add(M.window, winG.clone(), wx, y, wz, ry);
        const arch = new THREE.ConeGeometry(0.4, 0.6, 4); arch.rotateY(Math.PI / 4); arch.scale(1, 1, 0.35); arch.translate(0, 3.1, 0);
        wb.add(M.window, arch, wx, y, wz, ry);
      }
      wb.done(wg);
      const [nx, nz] = onFace(ry, 0, 1); wg.userData.n = new THREE.Vector3(nx, 0, nz); wg.userData.k = 0; walls.push(wg);
    }
    // Inside: the weight shaft in the middle, open on all sides (the clock's three weights run down it), and the
    // stone stair winding up round it along the walls, flight by flight with a landing in each corner – 334 steps
    // to the belfry, about 290 of them in the shaft.
    const ins = new Build(), R0 = 3.15, RM = (R0 + IN) / 2, WD = IN - R0 + 0.05, RISE = 0.18;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ins.box(M.iron, 0.22, 46, 0.22, sx * 1.35, 4, sz * 1.35);
    for (let y = 7.8; y < 50; y += 3.8) for (const ry of FACES) { const [x, z] = onFace(ry, 0, 1.35); ins.box(M.iron, 2.7, 0.14, 0.12, x, y, z, ry); }
    const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => [a * RM, c * RM]);
    let y = 4.2, steps = 0;
    for (let lap = 0; y < 49.4; lap++) for (let k = 0; k < 4 && y < 49.4; k++) {
      const [ax, az] = C[k], [bx, bz] = C[(k + 1) % 4], len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, ry = Math.atan2(dx, dz);
      ins.box(M.ashlar, WD, 0.25, WD, ax, y - 0.25, az);   // the corner landing
      const n = 10, tr = (len - WD) / n;
      for (let j = 0; j < n && y < 49.4; j++) {
        y += RISE; steps++;
        const u = WD / 2 + tr * (j + 0.5);
        ins.add(M.ashlar, new THREE.BoxGeometry(WD, 0.22, tr + 0.04).translate(0, -0.22, 0), ax + dx * u, y, az + dz * u, ry);
      }
      y += RISE;
    }
    // a lamp on each landing wall, every other lap
    ins.done(g, false);
    Object.assign(g.userData, { walls, steps });
  }

  // ---- clock stage: the dial room's walls, the gables above, the clock faces (a separate part, they move out)
  {
    const b = new Build();
    b.box(M.ashlar, W + 1.0, 1.4, W + 1.0, 0, 49.4, 0);
    b.box(M.stone, W + 0.6, 15, W + 0.6, 0, 50.6, 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { b.box(M.ashlar, 1.9, 15, 1.9, sx * (H - 0.1), 50.6, sz * (H - 0.1)); pinnacle(b, sx * (H + 0.1), 65.6, sz * (H + 0.1), 6.5, 1.7); }
    b.box(M.ashlar, W + 1.2, 1.0, W + 1.2, 0, 65.6, 0);
    for (const ry of FACES) {   // a steep gable over each dial, crockets along its edges
      const s = new THREE.Shape(); s.moveTo(-4.6, 0); s.lineTo(4.6, 0); s.lineTo(0, 4.6); s.closePath();
      const hole = new THREE.Path(); hole.moveTo(-1.6, 0.6); hole.lineTo(1.6, 0.6); hole.lineTo(0, 2.8); hole.closePath(); s.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.7, bevelEnabled: false }); g.translate(0, 0, -0.35);
      const [x, z] = onFace(ry, 0, H + 0.2); b.add(M.ashlar, g, x, 66.6, z, ry);
      for (let k = 0; k < 7; k++) { const u = k / 6, cr = new THREE.SphereGeometry(0.22, 6, 4); const [cx, cz] = onFace(ry, (u - 0.5) * 2 * 4.4 * (1 - Math.abs(u - 0.5) * 0) , H + 0.4); b.add(M.gold, cr, cx, 66.6 + 4.6 * (1 - Math.abs(u - 0.5) * 2) + 0.1, cz); }
    }
    b.done(mk('uhrstube'));
  }
  {
    const g = mk('ziffer'), dmap = dialCanvas(false), lmap = dialCanvas(true);
    const dialMat = softMaps(new THREE.MeshStandardMaterial({ map: dmap, emissiveMap: lmap, emissive: mix(P.yellow, P.peach, 0.25), emissiveIntensity: 0, roughness: 0.35, metalness: 0.1 }), 0.8);
    const frameMat = softMaps(new THREE.MeshStandardMaterial({ map: TX.frame, roughness: 0.55, metalness: 0.4, color: mix(P.yellow, P.text, 0.4) }), 1.3);
    const insMat = softMaps(new THREE.MeshStandardMaterial({ map: inscriptionTexture(), roughness: 0.5, metalness: 0.3 }), 0.6);
    const handMat = new THREE.MeshStandardMaterial({ color: mix(P.crust, P.blue, 0.35), metalness: 0.5, roughness: 0.4 });
    const minG = handShape(4.2 - 0.9, 0.16, 0.9), hourG = handShape(2.7 - 0.55, 0.2, 0.55);
    g.userData.dials = [];
    for (const ry of FACES) {
      const face = new THREE.Group(); face.rotation.y = ry; g.add(face);
      const out = new THREE.Group(); out.position.set(0, DIAL_Y, H + 0.32); face.add(out);   // the dial's own frame, z out of the wall
      const fr = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 9.4), frameMat); fr.position.z = 0.02; out.add(fr);   // in front of the wall face (6.30), not in it
      const dial = new THREE.Mesh(new THREE.CircleGeometry(DIAL_R, 96), dialMat); dial.position.z = 0.05; out.add(dial);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(DIAL_R + 0.08, 0.12, 8, 96), M.gold); rim.position.z = 0.08; out.add(rim);
      const ins = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 0.5), insMat); ins.position.set(0, -5.05, 0.215); out.add(ins);   // on the front of the cornice below (6.5 m out), not inside it
      const hour = new THREE.Mesh(hourG, handMat), min = new THREE.Mesh(minG, handMat);
      hour.position.z = 0.18; min.position.z = 0.3; hour.castShadow = min.castShadow = true; out.add(hour, min);
      const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.4, 16), M.gold); boss.rotation.x = Math.PI / 2; boss.position.z = 0.3; out.add(boss);
      g.userData.dials.push({ face, out, hour, min });
      fr.receiveShadow = dial.receiveShadow = true;
    }
    g.userData.dialMat = dialMat;
  }

  // ---- belfry: open arcades, and the bells inside (their own part)
  {
    const b = new Build();
    b.box(M.ashlar, W + 0.4, 0.8, W + 0.4, 0, 67.6, 0);
    for (const ry of FACES) { const wall = archWall(W - 1.4, 8.6, 3, 2.3, 4.6, 3.8, 0.9); const [x, z] = onFace(ry, 0, H - 0.45); b.add(M.stone, wall, x, 68.4, z, ry); }
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(M.ashlar, 1.6, 8.6, 1.6, sx * (H - 0.6), 68.4, sz * (H - 0.6));
    b.box(M.ashlar, W + 0.8, 1.2, W + 0.8, 0, 77, 0);
    b.box(M.dark, W - 1.5, 0.3, W - 1.5, 0, 68.3, 0);   // floor
    b.done(mk('glockenstube'));
  }
  {
    const g = mk('glocken'), b = new Build();
    // the bell frame: cast-iron beams
    for (const z of [-3.6, 3.6]) b.box(M.iron, 9.6, 0.5, 0.45, 0, 74.4, z);
    for (const x of [-3.6, 3.6]) b.box(M.iron, 0.45, 0.5, 9.6, x, 74.9, 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(M.iron, 0.4, 6.4, 0.4, sx * 4.7, 68.5, sz * 4.7);
    b.box(M.iron, 0.5, 0.6, 3.4, 0, 74.4, 0);
    b.done(g);
    // the Great Bell (13.7 t, 2.2 m high, 2.7 m across) and the four quarter bells (G#, F#, E, B)
    const BELLS = [{ id: 'great', R: 1.37, H: 2.2, x: 0, z: 0, y: BELL_Y + 0.3 },
      { id: 'q1', R: 0.56, H: 0.9, x: -3.3, z: -3.3, y: 72.0 }, { id: 'q2', R: 0.62, H: 0.98, x: 3.3, z: -3.3, y: 71.9 },
      { id: 'q3', R: 0.7, H: 1.1, x: 3.3, z: 3.3, y: 71.8 }, { id: 'q4', R: 0.98, H: 1.5, x: -3.3, z: 3.3, y: 71.3 }];
    g.userData.bells = BELLS.map((B) => {
      const m = new THREE.Mesh(bellGeometry(B.R, B.H), M.bronze); m.position.set(B.x, B.y, B.z); m.castShadow = true; g.add(m);
      const hang = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 74.4 - (B.y + B.H), 6), M.iron); hang.position.set(B.x, (74.4 + B.y + B.H) / 2, B.z); g.add(hang);
      // the hammer: on a pivot outside the bell, it is drawn back and falls against the sound bow
      const piv = new THREE.Group(); const dir = B.id === 'great' ? new THREE.Vector3(-1, 0, 0) : new THREE.Vector3(Math.sign(B.x), 0, 0);
      piv.position.set(B.x + dir.x * (B.R + 0.55), B.y + B.H * 0.75, B.z); g.add(piv);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, B.H * 0.75, 0.08), M.iron); arm.position.y = -B.H * 0.375; piv.add(arm);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(B.R * 0.12 + 0.05, B.R * 0.12 + 0.05, B.R * 0.28 + 0.1, 12), M.steel); head.rotation.z = Math.PI / 2; head.position.set(-dir.x * 0.18, -B.H * 0.72, 0); piv.add(head);
      return { ...B, mesh: m, piv, dir, hit: 0 };
    });
  }

  // ---- roof, Ayrton Light, spire
  {
    const b = new Build();
    const roof = new THREE.CylinderGeometry(3.0 * Math.SQRT2, (W / 2 + 0.2) * Math.SQRT2, 9, 4, 1, false); roof.rotateY(Math.PI / 4); roof.translate(0, 4.5, 0);
    b.add(M.roof, roof, 0, 78.2, 0);
    for (const ry of FACES) for (const [u, y, s] of [[-2.6, 79.4, 1], [0, 79.4, 1], [2.6, 79.4, 1], [-1.3, 82.6, 0.8], [1.3, 82.6, 0.8]]) {   // lucarnes, gabled dormers
      const inset = (y - 78.2) / 9 * (W / 2 + 0.2 - 3.0);
      const [x, z] = onFace(ry, u, W / 2 + 0.25 - inset);
      const d = new THREE.BoxGeometry(1.0 * s, 1.6 * s, 1.0 * s); d.translate(0, 0.8 * s, 0); b.add(M.roof, d, x, y, z, ry);
      const gab = new THREE.ConeGeometry(0.75 * s, 1.0 * s, 4); gab.rotateY(Math.PI / 4); gab.translate(0, 1.6 * s + 0.5 * s, 0); b.add(M.gold, gab, x, y, z, ry);
    }
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pinnacle(b, sx * (H + 0.2), 78.2, sz * (H + 0.2), 8.5, 1.5);   // the four corner pinnacles
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {   // gilded hip ridges
      const L = Math.hypot(9, (W / 2 + 0.2 - 3.0) * Math.SQRT2), r = new THREE.CylinderGeometry(0.09, 0.09, L, 6);
      r.rotateZ(Math.atan2((W / 2 + 0.2 - 3.0) * Math.SQRT2, 9)); r.rotateY(Math.atan2(sz, -sx) + Math.PI);
      r.translate(sx * (W / 2 + 3.2) / 2, 78.2 + 4.5, sz * (W / 2 + 3.2) / 2); b.add(M.gold, r);
    }
    b.box(M.roof, 6.4, 0.6, 6.4, 0, 87.2, 0);
    b.done(mk('dach'));
  }
  {
    const g = mk('ayrton'), b = new Build();
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; b.box(M.gold, 0.22, 3.6, 0.22, Math.cos(a) * 2.2, 87.8, Math.sin(a) * 2.2); }
    const cap = new THREE.CylinderGeometry(1.2, 2.6, 0.8, 8); cap.translate(0, 0.4, 0); b.add(M.roof, cap, 0, 91.4, 0);
    b.done(g);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.95, 1.95, 3.4, 8, 1, true), M.lantern); glass.position.y = 89.6; g.add(glass);
    const light = new THREE.PointLight(mix(P.yellow, P.text, 0.4), 0, 60, 1.6); light.position.y = 89.6; g.add(light);
    g.userData.light = light;
  }
  {
    const b = new Build();
    const sp = new THREE.CylinderGeometry(0.12, 1.2 * Math.SQRT2, 6.4, 4); sp.rotateY(Math.PI / 4); sp.translate(0, 3.2, 0); b.add(M.roof, sp, 0, 92.2, 0);
    for (let y = 93; y < 98; y += 1.1) { const ring = new THREE.TorusGeometry(Math.max(0.15, 1.1 * (1 - (y - 92.2) / 6.4)), 0.05, 4, 4); ring.rotateX(Math.PI / 2); ring.rotateY(Math.PI / 4); b.add(M.gold, ring, 0, y, 0); }
    const orb = new THREE.SphereGeometry(0.35, 16, 10); b.add(M.gold, orb, 0, 98.9, 0);
    const cross = new THREE.BoxGeometry(0.12, 1.4, 0.12); cross.translate(0, 0.7, 0); b.add(M.gold, cross, 0, 99.1, 0);
    const bar = new THREE.BoxGeometry(0.7, 0.12, 0.12); b.add(M.gold, bar, 0, 99.9, 0);
    b.done(mk('spitze'));
  }

  // ---- the Great Clock's movement in the clock room below the dials, its pendulum, the drive to the four dials
  {
    const g = mk('uhrwerk'), b = new Build(), Y = 51.6;
    b.box(M.iron, 4.6, 0.35, 0.3, 0, Y, -0.9); b.box(M.iron, 4.6, 0.35, 0.3, 0, Y, 0.9);           // the bed
    for (const x of [-2.1, 2.1]) for (const z of [-0.9, 0.9]) b.box(M.iron, 0.3, 1.6, 0.3, x, Y - 1.6, z);
    for (const x of [-1.6, 0, 1.6]) { b.box(M.iron, 0.18, 1.9, 0.12, x - 0.5, Y + 0.35, -0.9); b.box(M.iron, 0.18, 1.9, 0.12, x + 0.5, Y + 0.35, -0.9);   // the three trains' frames
      b.box(M.iron, 0.18, 1.9, 0.12, x - 0.5, Y + 0.35, 0.9); b.box(M.iron, 0.18, 1.9, 0.12, x + 0.5, Y + 0.35, 0.9); }
    b.box(M.dark, W - 1.0, 0.3, W - 1.0, 0, Y - 1.85, 0);   // the clock room floor, its top just above the shaft top
    b.done(g);
    // gears: going train in the middle, striking (hour) on one side, chiming (quarters) on the other
    const gears = [];
    const addGear = (train, r, teeth, x, y, z, speed) => { const m = new THREE.Mesh(gearGeometry(r, teeth, 0.07), M.brass); m.position.set(x, y, z); m.castShadow = true; g.add(m); gears.push({ m, train, speed }); };
    addGear('go', 0.62, 72, 0, Y + 0.95, 0, 1); addGear('go', 0.28, 30, 0.55, Y + 1.25, 0.25, -2.4); addGear('go', 0.38, 40, -0.5, Y + 1.5, -0.3, 1.8);
    addGear('go', 0.18, 15, -0.2, Y + 1.95, 0.35, -4);
    addGear('strike', 0.8, 90, -1.6, Y + 1.05, 0, 1); addGear('strike', 0.35, 36, -1.0, Y + 1.55, 0.3, -2.2); addGear('strike', 0.22, 20, -1.75, Y + 2.0, -0.2, 3.5);
    addGear('chime', 0.72, 84, 1.6, Y + 1.0, 0, 1); addGear('chime', 0.32, 32, 1.05, Y + 1.5, -0.3, -2.3); addGear('chime', 0.2, 18, 1.7, Y + 1.95, 0.25, 3.7);
    // barrels with the cables down to the weights
    for (const [x, train] of [[-1.6, 'strike'], [0, 'go'], [1.6, 'chime']]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.2, 20), M.steel); bar.rotation.x = Math.PI / 2; bar.position.set(x, Y + 0.45, 0); g.add(bar);
      gears.push({ m: bar, train, speed: 0.5, axis: 'y' });
    }
    // fly fans: air brakes that spin while the bells are rung
    const flies = [];
    for (const [x, train] of [[-1.6, 'strike'], [1.6, 'chime']]) {
      const f = new THREE.Group(); f.position.set(x, Y + 2.7, 0); g.add(f);
      const vane = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.4, 0.03), M.steel); vane.position.y = 0.25; f.add(vane);
      const v2 = vane.clone(); v2.rotation.y = Math.PI / 2; f.add(v2);
      const ax = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), M.steel); ax.position.y = -0.1; f.add(ax);
      flies.push({ f, train, spin: 0 });
    }
    // the double three-legged gravity escapement
    const esc = new THREE.Group(); esc.position.set(0, Y + 2.35, 0.55); g.add(esc);
    for (let k = 0; k < 3; k++) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.04), M.steel); leg.position.y = 0.21; const p = new THREE.Group(); p.rotation.z = k * Math.PI * 2 / 3; p.add(leg); esc.add(p); }
    // pendulum: 4.4 m long, 310 kg (the bob 203 kg), one beat every two seconds
    const pend = new THREE.Group(); pend.position.set(0, Y + 2.2, 1.25); g.add(pend);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 4.4, 8), M.steel); rod.position.y = -2.2; pend.add(rod);
    const bob = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.7, 24), M.brass); bob.position.y = -4.3; pend.add(bob);
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 12), M.bronze); tray.position.y = -2.4; pend.add(tray);   // the stack of old pennies
    // leading-off work: rods from the movement up to the four dials' motion works
    const lo = new Build();
    lo.box(M.steel, 0.09, DIAL_Y - (Y + 2.6), 0.09, 0, Y + 2.6, 0);
    for (const ry of FACES) { const [x, z] = onFace(ry, 0, (H - 0.3) / 2); const rodG = new THREE.CylinderGeometry(0.05, 0.05, H - 0.3, 8); rodG.rotateX(Math.PI / 2); lo.add(M.steel, rodG, x, DIAL_Y, z, ry); }
    const gb = new THREE.BoxGeometry(0.6, 0.6, 0.6); lo.add(M.brass, gb, 0, DIAL_Y, 0);
    lo.done(g, false);
    // the weights hanging in the shaft (the going weight, and the heavier ones for chiming and striking)
    const weights = [];
    for (const [x, w] of [[-1.6, 0.9], [0, 0.45], [1.6, 0.8]]) {
      const cab = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 4), M.steel); g.add(cab);
      const wt = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, w), M.iron); g.add(wt); weights.push({ cab, wt, x, top: Y + 0.45 });
    }
    Object.assign(g.userData, { gears, flies, esc, pend, weights, Y });
  }
  return parts;
}
export { FACES, onFace };
