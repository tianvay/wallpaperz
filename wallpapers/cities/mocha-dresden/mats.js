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
export function boxMat({ map = null, tile = [4, 4], color = 0xffffff, rough = 0.85, metal = 0, bump = 0.035, emissive = null, side = THREE.FrontSide } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side });
  if (emissive) { m.emissive = new THREE.Color(emissive); }
  if (map) m.map = map;
  const U = { tile: { value: new THREE.Vector2(...tile) }, glow: { value: 0 } };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP; varying vec3 vBN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position; vBN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vBP; varying vec3 vBN; uniform vec2 tile; uniform float glow; ${GLSL_NOISE}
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
        diffuseColor.rgb *= 1.0 - 0.18 * smoothstep(0.55, 0.8, fb(vec3(vBP.x * 0.8, vBP.y * 0.06, vBP.z * 0.8)));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_MAP
        { vec2 bUV2 = boxUV(); float nearB = 1.0 - smoothstep(0.6, 2.0, length(fwidth(bUV2)) * 1024.0);
          float hh = dot(texture2D(map, bUV2, 1.0).rgb, vec3(0.3, 0.59, 0.11));
          vec2 dH = vec2(dFdx(hh), dFdy(hh)) * ${bump.toFixed(3)} * 20.0 * nearB;   // pixel bump only up close: from afar it is noise that crawls
          vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition), R1 = cross(sY, normal), R2 = cross(normal, sX);
          float det = dot(sX, R1); vec3 nb = abs(det) * normal - sign(det) * (dH.x * R1 + dH.y * R2);
          if (abs(det) > 1e-10 && dot(nb, nb) > 1e-20) normal = normalize(nb); }   // degenerate derivatives (edge pixels) would give NaN
        #endif`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * glow * (0.75 + 0.25 * vn(vBP * 0.08));');   // floodlit at night
  };
  m.customProgramCacheKey = () => 'box' + (map ? 1 : 0) + bump;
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
  gold: new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.peach, 0.35), metalness: 1, roughness: 0.32 }),
  iron: new THREE.MeshStandardMaterial({ color: mix(P.crust, P.blue, 0.22), metalness: 0.6, roughness: 0.45 }),
  dark: new THREE.MeshStandardMaterial({ color: P.crust, roughness: 0.9 }),
  bronze: new THREE.MeshStandardMaterial({ color: mix(P.peach, P.s1, 0.45).lerp(P.green, 0.08), metalness: 0.95, roughness: 0.38 }),
  brass: new THREE.MeshStandardMaterial({ color: mix(P.yellow, P.peach, 0.5).lerp(P.s2, 0.2), metalness: 1, roughness: 0.3 }),
  steel: new THREE.MeshStandardMaterial({ color: mix(P.o1, P.blue, 0.15), metalness: 0.9, roughness: 0.35 }),
  window: new THREE.MeshStandardMaterial({ color: P.crust, roughness: 0.4, emissive: mix(P.yellow, P.peach, 0.4), emissiveIntensity: 0 }),
  lantern: new THREE.MeshStandardMaterial({ color: mix(P.text, P.yellow, 0.4), roughness: 0.2, emissive: mix(P.yellow, P.text, 0.3), emissiveIntensity: 0 }),
};
M.frame = boxMat({ color: 0xffffff, rough: 0.5, metal: 0.25, bump: 0.02 });
