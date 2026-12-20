// mats.js: textures, the box-mapped stone material and the shared materials of Mocha Dresden (from Mocha London's
// tower.js). 1 unit = 1 m.
import { THREE, mergeGeometries, P, mix, makeRng, GLSL_NOISE } from './base.js';

// ---------------------------------------------------------------------------------------------- textures
const loader = new THREE.TextureLoader();
export function tex(name, rep = true) {
  const t = loader.load(`tex/${name}.jpg`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const TX = { facade: tex('facade'), ashlar: tex('ashlar'), roof: tex('roof') };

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
