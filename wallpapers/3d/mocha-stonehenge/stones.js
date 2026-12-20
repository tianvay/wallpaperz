// stones.js: the plan of Stonehenge, stone by stone (Petrie numbers), in its state today.
// Sources: stonesofstonehenge.org.uk (per-stone heights and weights: a height is given only for stones that stand),
// English Heritage (history, restorations), Wikipedia (dimensions, Heel Stone), Thom et al. 1974 (axis 49.95° true).
// Where a fallen stone lies and which way it fell is only roughly known: those placements are approximate.
// state: stand | lean | fallen | stump | missing. Fallen, stumped and missing stones also get a hologram ("ghost") where
// they once stood. Frame: x = east, y = up, z = south; azimuths from true north, clockwise.
export const AXIS_AZ = 49.95;
export const R = { sarsen: 15.25, blue: 11.6, aubrey: 43.25, bank: 47.5, ditch: 52.5, counterscarp: 57.5, compass: 64, heel: 77.4 };
const rad = Math.PI / 180;
const at = (az, r) => [Math.sin(az * rad) * r, 0, -Math.cos(az * rad) * r];
const face = (az) => Math.PI - az * rad;          // a stone's broad face towards the centre

// colours (Catppuccin-tinted): sarsen a warm grey, bluestones blue-grey dolerite, the Altar Stone a green-grey sandstone
const SARSEN = 0x9a958f, BLUE = 0x6f7787, ALTAR = 0x7f8578, HEEL = 0x8f8a80;

export const LAYERS = [   // lift: how high the layer floats in the exploded view; delay: when it starts to rise (0..1)
  { id: 'aussen', name: 'Außensteine', kind: 'sarsen', height: 0, delay: 0 },
  { id: 'sarsen', name: 'Sarsen-Kreis', kind: 'sarsen', height: 2.5, delay: 0 },
  { id: 'lintel', name: 'Decksteine', kind: 'sarsen', height: 8, delay: 0.08 },
  { id: 'blueC', name: 'Blaustein-Kreis', kind: 'blue', height: 12.5, delay: 0.16 },
  { id: 'tri', name: 'Trilithen', kind: 'sarsen', height: 16, delay: 0.24 },
  { id: 'triL', name: 'Trilithen-Decksteine', kind: 'sarsen', height: 23.5, delay: 0.3 },
  { id: 'blueH', name: 'Blaustein-Hufeisen', kind: 'blue', height: 30, delay: 0.38 },
  { id: 'altar', name: 'Altarstein', kind: 'altar', height: 35, delay: 0.45 },
];

export const STONES = [];
let seed = 1;
const add = (s) => { s.seed = seed++; STONES.push(s); return s; };
const lying = (home, az, out, len, d, extra = {}) => {   // a stone fallen flat from its socket, outwards (out = 1) or inwards (-1)
  const [x, , z] = home, dx = Math.sin(az * rad) * out, dz = -Math.cos(az * rad) * out;
  return { pos: [x + dx * 0.6, d / 2 - 0.3, z + dz * 0.6], rot: [out * (Math.PI / 2 - 0.06), face(az) + (extra.yaw || 0), extra.roll ?? 0.1 * Math.sign(extra.yaw || 1)] };
};

// ---- sarsen circle: 30 uprights, stone 1 just east of the axis, numbered clockwise; 12° apart
const SAZ = (k) => AXIS_AZ + 6 + 12 * (k - 1);
const UP_H = { 1: 3.96, 2: 4.27, 3: 4.16, 4: 4.27, 5: 4.27, 6: 4.19, 7: 3.96, 10: 3.96, 11: 2.74, 16: 4.27, 21: 3.96, 22: 3.81, 23: 3.81, 27: 3.96, 28: 3.96, 29: 3.96, 30: 3.96 };
const FALLEN = { 12: { out: -1, yaw: 0.25 }, 14: { out: 1, yaw: -0.2 }, 15: { out: 1, yaw: 0.15 }, 19: { out: -1, yaw: -0.3 }, 25: { out: -1, yaw: 0.2 } };
const STUMP = { 8: 0.55, 9: 0.3, 26: 0.4 };
const MISSING = [13, 17, 18, 20, 24];
const LINTEL_ON = [130, 101, 102, 105, 107, 122];          // the six still in place
const lintelOver = (n) => { const k = n - 100; return [k === 1 ? 30 : k - 1, k]; };   // lintel 100+k rests on uprights k-1 and k
const lintelUp = new Set(LINTEL_ON);
for (let k = 1; k <= 30; k++) {
  const az = SAZ(k), home = at(az, R.sarsen), w = k === 11 ? 1.1 : 2.1, h = UP_H[k] ?? 4.1;
  // tenons show on top of a standing upright where its lintel is gone
  const tenons = [];
  if (!lintelUp.has(100 + k)) tenons.push(0.55);                       // toward stone k-1
  if (!lintelUp.has(100 + (k === 30 ? 1 : k + 1))) tenons.push(-0.55);  // toward stone k+1
  const base = { id: String(k), layer: 'sarsen', shape: 'sarsen', w, h: k === 11 ? 2.74 : 4.1, d: 1.1, bury: 1.0, color: SARSEN, home: { pos: home, rot: [0, face(az), 0] } };
  if (MISSING.includes(k)) add({ ...base, state: 'missing', pos: home, rot: [0, face(az), 0] });
  else if (FALLEN[k]) add({ ...base, state: 'fallen', bury: 0.3, ...lying(home, az, FALLEN[k].out, 4.1, 1.1, FALLEN[k]) });
  else if (STUMP[k]) add({ ...base, state: 'stump', h: STUMP[k], bury: 0.4, pos: home, rot: [0, face(az), 0.05] });
  else add({ ...base, state: 'stand', h, tenons: k === 11 ? null : tenons, pos: home, rot: [0, face(az) + (k % 3 - 1) * 0.02, (k % 2 ? 1 : -1) * 0.012] });
}
// ---- the outer lintels: 30, curved to the circle, tongue-and-groove to each other
for (let n = 101; n <= 130; n++) {
  const [a, b] = lintelOver(n), az = (SAZ(a) + (a > b ? SAZ(b) + 360 : SAZ(b))) / 2, home = at(az, R.sarsen - 0.08);
  const base = { id: String(n), layer: 'lintel', shape: 'lintel', w: 3.2, h: 0.8, d: 1.0, bury: 0, curve: 0.084, taper: 0, color: SARSEN,
    home: { pos: [home[0], 4.1, home[2]], rot: [0, face(az), 0] } };
  if (lintelUp.has(n)) add({ ...base, state: 'stand', pos: [home[0], n === 122 ? 3.86 : 4.05, home[2]], rot: [0, face(az), 0] });
  else if (n === 120 || n === 127) {   // broken lintels lying in the grass near their place
    const g = at(az + (n === 120 ? 2 : -3), R.sarsen + 2.6);
    add({ ...base, w: 2.2, ghost: { w: 3.2 }, state: 'fallen', pos: [g[0], 0.25, g[2]], rot: [0.1, face(az) + 0.5, 0.06] });
  } else add({ ...base, state: 'missing', pos: base.home.pos, rot: base.home.rot });
}

// ---- trilithons: a horseshoe open to the north-east, tallest (the Great Trilithon) on the axis
const TRI = [   // [az, r, left upright, right upright, height L, height R, lintel, state]
  [112, 7.7, 51, 52, 4.98, 5.08, 152, 'stand'],
  [170, 8.4, 53, 54, 5.18, 5.18, 154, 'stand'],
  [AXIS_AZ + 180, 9.0, 55, 56, 6.7, 6.7, 156, 'great'],
  [290, 8.4, 57, 58, 5.18, 5.18, 158, 'stand'],
  [348, 7.7, 59, 60, 5.03, 5.03, 160, 'north'],
];
for (const [az, r, a, b, ha, hb, ln, st] of TRI) {
  const c = at(az, r), tx = [-Math.cos(az * rad), 0, -Math.sin(az * rad)];   // the tangent (local +x)
  const great = st === 'great', w = great ? 2.4 : 2.2, off = w / 2 + 0.16;
  const posA = [c[0] + tx[0] * off, 0, c[2] + tx[2] * off], posB = [c[0] - tx[0] * off, 0, c[2] - tx[2] * off];
  const up = (id, pos, h, extra = {}) => ({ id: String(id), layer: 'tri', shape: 'sarsen', w, h, d: 1.25, bury: great ? 2.4 : 1.6, color: SARSEN, taper: 0.09,
    home: { pos, rot: [0, face(az), 0] }, ...extra });
  const top = Math.min(ha, hb), lin = { id: String(ln), layer: 'triL', shape: 'lintel', w: great ? 4.9 : 4.6, h: 1.05, d: 1.1, bury: 0, taper: 0, color: SARSEN,
    home: { pos: [c[0], top, c[2]], rot: [0, face(az), 0] } };
  if (st === 'great') {
    // 56 stands (straightened 1901); 55 fell and broke, its upper part lies across the Altar Stone; 156 lies on edge there
    add(up(56, posB, 6.7, { state: 'stand', pos: posB, rot: [0, face(az), 0.01] }));
    add(up(55, posA, 6.7, { state: 'fallen', bury: 0.2, h: 4.2, ghost: { h: 6.7 }, pos: [posA[0] * 0.75 + 0.4, 0.62, posA[2] * 0.75 + 0.2], rot: [-Math.PI / 2, face(az) + 0.18, 0.08] }));
    add({ ...lin, state: 'fallen', ghost: { rot0: true }, pos: [c[0] * 0.5 - 0.6, 0.55, c[2] * 0.5 + 0.9], rot: [0, face(az) + 1.25, Math.PI / 2] });
  } else if (st === 'north') {
    // 60 stands; 59 lies in pieces, so does its lintel 160
    add(up(60, posB, 5.03, { state: 'stand', pos: posB, rot: [0, face(az), 0] }));
    add(up(59, posA, 5.0, { state: 'fallen', bury: 0.2, h: 2.2, ghost: { h: 5.03 }, pos: [posA[0] * 0.8, 0.6, posA[2] * 0.8], rot: [-Math.PI / 2, face(az) - 0.1, 0.1] }));
    add(up('59b', posA, 1.8, { state: 'fallen', bury: 0.1, home: null, pos: [posA[0] * 0.55 - 0.3, 0.55, posA[2] * 0.55], rot: [-Math.PI / 2, face(az) - 0.35, -0.12] }));
    add({ ...lin, state: 'fallen', w: 1.8, ghost: { w: 4.6 }, pos: [c[0] * 0.66 + 1.4, 0.5, c[2] * 0.66 - 0.6], rot: [0.05, face(az) + 0.6, 0.02] });
    add({ ...lin, id: '160b', w: 1.6, home: null, state: 'fallen', pos: [c[0] * 0.66 - 1.3, 0.48, c[2] * 0.66 - 1.4], rot: [0.04, face(az) - 0.4, 0.05] });
  } else {
    add(up(a, posA, ha, { state: 'stand', pos: posA, rot: [0, face(az), 0] }));
    add(up(b, posB, hb, { state: 'stand', pos: posB, rot: [0, face(az), 0] }));
    add({ ...lin, state: 'stand', pos: [c[0], top, c[2]], rot: [0, face(az), 0] });
  }
}

// ---- bluestone circle: some 60 sockets; 19 numbered survivors (31-49), standing, leaning, fallen or stumps
const BC_N = 60, BC = (i) => AXIS_AZ + 4 + i * 6;
const BC_STAND = { 31: 1.88, 33: 1.68, 34: 0.97, 37: 1.27, 46: 0.96, 47: 1.45, 49: 1.9 };
const BC_FALL = [32, 35, 36, 39, 41, 42, 45, 48], BC_STUMP = [38, 40, 43, 44];
const bcSlot = {}; for (let i = 0; i < 19; i++) bcSlot[31 + i] = Math.round(i * (BC_N - 1) / 18.6);
const usedBC = new Set(Object.values(bcSlot));
for (let i = 0; i < BC_N; i++) {
  const az = BC(i), home = at(az, R.blue), id = Object.keys(bcSlot).find((k) => bcSlot[k] === i);
  const base = { layer: 'blueC', shape: 'blue', w: 0.9 + ((i * 37) % 5) * 0.08, h: 1.85, d: 0.65, bury: 0.7, color: BLUE, home: { pos: home, rot: [0, face(az), 0] } };
  if (!id) { add({ ...base, id: '', state: 'missing', pos: home, rot: [0, face(az), 0] }); continue; }
  const n = +id;
  if (BC_STAND[n]) add({ ...base, id, state: 'stand', h: BC_STAND[n], pos: home, rot: [0, face(az) + 0.06 * ((n % 3) - 1), 0.03 * ((n % 2) * 2 - 1)] });
  else if (n === 36) add({ ...base, id, shape: 'lintel', w: 2.0, h: 0.55, d: 0.7, state: 'fallen', pos: [home[0], 0.2, home[2]], rot: [0.05, face(az) + 0.3, 0] });   // a former bluestone lintel
  else if (BC_FALL.includes(n)) add({ ...base, id, state: n % 2 ? 'fallen' : 'lean', ...(n % 2 ? lying(home, az, -1, 1.8, 0.65, { yaw: 0.3 }) : { pos: home, rot: [0.42, face(az), 0.1] }) });
  else add({ ...base, id, state: 'stump', h: 0.3, bury: 0.3, pos: home, rot: [0, face(az), 0] });
}
{ const az = AXIS_AZ + 18, p = at(az, R.blue - 1); add({ id: '150', layer: 'blueC', shape: 'lintel', w: 1.9, h: 0.5, d: 0.7, color: BLUE, state: 'fallen', pos: [p[0], 0.18, p[2]], rot: [0, face(az) + 0.7, 0.03] }); }

// ---- bluestone horseshoe: 19 slender dressed pillars inside the trilithons (61-72 numbered today)
const BH_N = 19, BH = (i) => 108 + i * (244 / (BH_N - 1)), BH_R = (az) => 6.0 + 0.7 * Math.cos((az - AXIS_AZ - 180) * rad);
const BH_STAND = { 61: 1.75, 62: 2.03, 63: 2.11, 68: 2.49, 69: 2.59, 70: 2.34 }, BH_FALL = [67, 72], BH_STUMP = [64, 65, 66, 71];
const bhSlot = {}; for (let i = 0; i < 12; i++) bhSlot[61 + i] = Math.round(i * (BH_N - 1) / 11);
for (let i = 0; i < BH_N; i++) {
  const az = BH(i), home = at(az, BH_R(az)), id = Object.keys(bhSlot).find((k) => bhSlot[k] === i);
  const base = { layer: 'blueH', shape: 'blue', w: 0.62, h: 2.3, d: 0.5, bury: 0.8, color: BLUE, taper: 0.18, home: { pos: home, rot: [0, face(az), 0] } };
  if (!id) { add({ ...base, id: '', state: 'missing', pos: home, rot: [0, face(az), 0] }); continue; }
  const n = +id;
  if (BH_STAND[n]) add({ ...base, id, state: 'stand', h: BH_STAND[n], pos: home, rot: [0, face(az), 0.02] });
  else if (BH_FALL.includes(n)) add({ ...base, id, state: 'fallen', ...lying(home, az, -1, 2.2, 0.5, { yaw: -0.25 }) });
  else add({ ...base, id, state: 'stump', h: 0.25, bury: 0.3, pos: home, rot: [0, face(az), 0] });
}

// ---- the Altar Stone: 4.9 x 1.0 x 0.5 m, flat, at 80° to the axis, broken under 55b and 156
{
  const az = AXIS_AZ + 180, p = at(az, 4.6), yaw = face(az) + 10 * rad;
  add({ id: '80', layer: 'altar', shape: 'lintel', w: 4.9, h: 0.5, d: 1.0, bury: 0.15, taper: 0, color: ALTAR, state: 'stand', pos: [p[0], -0.12, p[2]], rot: [0, yaw, 0] });
}

// ---- outliers: Heel Stone, Slaughter Stone, the Station Stones (a 5:12 rectangle on the Aubrey circle)
{
  const hp = at(50.9, R.heel);
  add({ id: '96', layer: 'aussen', shape: 'boulder', w: 2.4, h: 4.7, d: 2.1, bury: 1.2, taper: 0.28, color: HEEL, state: 'stand', lean: [0, -0.5], pos: hp, rot: [0, face(50.9), 0] });
  const sp = at(AXIS_AZ + 3.5, 49.5);
  add({ id: '95', layer: 'aussen', shape: 'sarsen', w: 2.1, h: 4.9, d: 0.8, bury: 0, color: SARSEN, state: 'fallen', pos: [sp[0], 0.25, sp[2]], rot: [Math.PI / 2, face(AXIS_AZ + 3.5) + Math.PI, 0.03] });
  const k = Math.atan(12 / 5) / rad;   // the corners' angle from the axis
  const corner = (az) => at(az, R.aubrey);
  const s91 = corner(AXIS_AZ + k), s93 = corner(AXIS_AZ + 180 + k), s92 = corner(AXIS_AZ + 180 - k), s94 = corner(AXIS_AZ - k);
  add({ id: '91', layer: 'aussen', shape: 'boulder', w: 2.7, h: 1.2, d: 0.9, bury: 0.2, color: SARSEN, state: 'fallen', pos: [s91[0], 0.3, s91[2]], rot: [Math.PI / 2 - 0.2, face(AXIS_AZ + k), 0], home: { pos: s91, rot: [0, face(AXIS_AZ + k), 0] } });
  add({ id: '93', layer: 'aussen', shape: 'boulder', w: 1.3, h: 1.22, d: 1.0, bury: 0.4, color: SARSEN, state: 'stand', pos: s93, rot: [0, face(AXIS_AZ + 180 + k), 0] });
  add({ id: '92', layer: 'aussen', shape: 'boulder', w: 1.4, h: 2.0, d: 1.0, bury: 0, color: SARSEN, state: 'missing', pos: s92, rot: [0, face(AXIS_AZ + 180 - k), 0] });
  add({ id: '94', layer: 'aussen', shape: 'boulder', w: 1.4, h: 2.0, d: 1.0, bury: 0, color: SARSEN, state: 'missing', pos: s94, rot: [0, face(AXIS_AZ - k), 0] });
}
// counts for the HUD
export const COUNT = STONES.reduce((c, s) => { c[s.state] = (c[s.state] || 0) + 1; return c; }, {});
