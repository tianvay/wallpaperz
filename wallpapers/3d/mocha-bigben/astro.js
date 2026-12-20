// astro.js: the sky over Stonehenge, computed from the system clock.
// Low-precision formulas (about 0.01° for the sun, 0.3° for the moon): plenty for a wallpaper and for the solstice
// countdown (a few minutes). All directions are in the scene's frame: x = east, y = up, z = south (north is -z).
export const LAT = 51.50073, LON = -0.12463;          // Elizabeth Tower, Westminster
const rad = Math.PI / 180, deg = 180 / Math.PI;
const days = (ms) => ms / 864e5 - 10957.5;             // days since J2000.0 (2000-01-01 12:00 UTC)
const wrap = (a) => ((a % 360) + 360) % 360;

function sunEcl(d) {   // ecliptic longitude of the sun (degrees) and the obliquity
  const g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
  return { lon: wrap(q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)), eps: 23.439 - 0.00000036 * d };
}
export function lst(ms) {   // local sidereal time, radians
  const d = days(ms);
  return wrap(280.46061837 + 360.98564736629 * d + LON) * rad;
}
// equatorial (ra, dec in radians) -> horizontal unit vector in the scene frame, for local sidereal time th
export function horiz(ra, dec, th, out = [0, 0, 0]) {
  const H = th - ra, la = LAT * rad;
  const e = -Math.cos(dec) * Math.sin(H);
  const n = Math.sin(dec) * Math.cos(la) - Math.cos(dec) * Math.cos(H) * Math.sin(la);
  const u = Math.sin(dec) * Math.sin(la) + Math.cos(dec) * Math.cos(H) * Math.cos(la);
  out[0] = e; out[1] = u; out[2] = -n; return out;
}
const eclToEq = (lon, lat, eps) => {
  const l = lon * rad, b = lat * rad, e = eps * rad;
  return { ra: Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l)),
    dec: Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l)) };
};
const altAz = (v) => ({ alt: Math.asin(Math.max(-1, Math.min(1, v[1]))) * deg, az: wrap(Math.atan2(v[0], -v[2]) * deg) });

export function sun(ms) {   // { dir: [x,y,z], alt, az (from north, clockwise), lon }
  const d = days(ms), s = sunEcl(d), q = eclToEq(s.lon, 0, s.eps), dir = horiz(q.ra, q.dec, lst(ms));
  return { dir, ...altAz(dir), lon: s.lon };
}
export function moon(ms) {   // { dir, alt, az, phase 0..1 (0 new, .5 full), lit (illuminated fraction), waxing }
  const d = days(ms);
  const L = 218.316 + 13.176396 * d, M = (134.963 + 13.064993 * d) * rad, F = (93.272 + 13.229350 * d) * rad;
  const D = (297.850 + 12.190749 * d) * rad;
  const lon = wrap(L + 6.289 * Math.sin(M) + 1.274 * Math.sin(2 * D - M) + 0.658 * Math.sin(2 * D) + 0.214 * Math.sin(2 * M));
  const lat = 5.128 * Math.sin(F);
  const s = sunEcl(d), q = eclToEq(lon, lat, s.eps), dir = horiz(q.ra, q.dec, lst(ms));
  const el = wrap(lon - s.lon);
  return { dir, ...altAz(dir), phase: el / 360, lit: (1 - Math.cos(el * rad)) / 2, waxing: el < 180 };
}
// the next time the sun reaches ecliptic longitude `target` (90 = June solstice, 270 = December solstice)
export function nextSolar(ms, target) {
  let t = ms + wrap(target - sunEcl(days(ms)).lon) / 0.9856 * 864e5;
  for (let i = 0; i < 4; i++) {
    let diff = target - sunEcl(days(t)).lon; diff = ((diff + 540) % 360) - 180;
    t += diff / 0.9856 * 864e5;
  }
  return t;
}
export function nextSolstice(ms) {
  const a = nextSolar(ms, 90), b = nextSolar(ms, 270);
  return a < b ? { t: a, summer: true } : { t: b, summer: false };
}
// sunrise and sunset (sun's upper limb, refraction: -0.833°) of the UTC day around ms, with their azimuths
export function riseSet(ms) {
  const day0 = Math.floor(ms / 864e5) * 864e5, f = (t) => sun(t).alt + 0.833;
  const out = {}; let prev = f(day0);
  for (let m = 10; m <= 1440; m += 10) {
    const t = day0 + m * 6e4, v = f(t);
    if ((prev < 0) !== (v < 0)) {
      let a = t - 6e5, b = t;
      for (let i = 0; i < 20; i++) { const c = (a + b) / 2; if ((f(a) < 0) === (f(c) < 0)) a = c; else b = c; }
      const at = (a + b) / 2; out[v > 0 ? 'rise' : 'set'] = { t: at, az: sun(at).az };
    }
    prev = v;
  }
  return out;
}

// bright stars (J2000 ra hours, dec degrees, magnitude) and the lines of a few constellations
export const STARS = {
  sirius: [6.752, -16.72, -1.46], canopus: [6.4, -52.7, -0.7], arcturus: [14.261, 19.18, -0.05], vega: [18.616, 38.78, 0.03],
  capella: [5.278, 46.0, 0.08], rigel: [5.242, -8.2, 0.13], procyon: [7.655, 5.22, 0.34], betelgeuse: [5.919, 7.41, 0.5],
  altair: [19.846, 8.87, 0.76], aldebaran: [4.599, 16.51, 0.86], antares: [16.49, -26.43, 0.96], spica: [13.42, -11.16, 0.97],
  pollux: [7.755, 28.03, 1.14], fomalhaut: [22.961, -29.62, 1.16], deneb: [20.69, 45.28, 1.25], regulus: [10.139, 11.97, 1.35],
  castor: [7.577, 31.89, 1.58], bellatrix: [5.419, 6.35, 1.64], alnilam: [5.603, -1.2, 1.69], alnitak: [5.679, -1.94, 1.77],
  mintaka: [5.533, -0.3, 2.23], saiph: [5.796, -9.67, 2.09], polaris: [2.53, 89.26, 1.98],
  dubhe: [11.062, 61.75, 1.79], merak: [11.031, 56.38, 2.37], phecda: [11.897, 53.69, 2.44], megrez: [12.257, 57.03, 3.31],
  alioth: [12.9, 55.96, 1.77], mizar: [13.399, 54.93, 2.27], alkaid: [13.792, 49.31, 1.86],
  schedar: [0.675, 56.54, 2.24], caph: [0.153, 59.15, 2.28], gcas: [0.945, 60.72, 2.15], ruchbah: [1.43, 60.24, 2.68], segin: [1.907, 63.67, 3.35],
  alcyone: [3.791, 24.1, 2.87], elnath: [5.438, 28.61, 1.65], hamal: [2.12, 23.46, 2.0], mirfak: [3.405, 49.86, 1.79],
  algol: [3.136, 40.96, 2.1], alpheratz: [0.14, 29.09, 2.06], markab: [23.079, 15.21, 2.49], scheat: [23.063, 28.08, 2.42],
  algenib: [0.22, 15.18, 2.83], denebola: [11.818, 14.57, 2.14], algieba: [10.333, 19.84, 2.08], alhena: [6.628, 16.4, 1.93],
  menkalinan: [5.992, 44.95, 1.9], kochab: [14.845, 74.16, 2.08], eltanin: [17.943, 51.49, 2.24], sadr: [20.37, 40.26, 2.23],
  albireo: [19.512, 27.96, 3.08], rasalhague: [17.582, 12.56, 2.08], mirach: [1.162, 35.62, 2.05], almach: [2.065, 42.33, 2.1],
};
export const LINES = [
  ['betelgeuse', 'bellatrix'], ['bellatrix', 'mintaka'], ['betelgeuse', 'alnitak'], ['mintaka', 'alnilam'], ['alnilam', 'alnitak'],
  ['mintaka', 'rigel'], ['alnitak', 'saiph'],                                                                          // Orion
  ['dubhe', 'merak'], ['merak', 'phecda'], ['phecda', 'megrez'], ['megrez', 'dubhe'], ['megrez', 'alioth'], ['alioth', 'mizar'], ['mizar', 'alkaid'],   // Großer Wagen
  ['caph', 'schedar'], ['schedar', 'gcas'], ['gcas', 'ruchbah'], ['ruchbah', 'segin'],                                  // Kassiopeia
  ['alpheratz', 'scheat'], ['scheat', 'markab'], ['markab', 'algenib'], ['algenib', 'alpheratz'],                      // Pegasus-Quadrat
  ['vega', 'deneb'], ['deneb', 'altair'], ['altair', 'vega'],                                                          // Sommerdreieck
  ['castor', 'pollux'], ['aldebaran', 'elnath'], ['capella', 'menkalinan'],
];
