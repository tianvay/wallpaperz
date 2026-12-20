// Mocha Dresden: the city on the Elbe as a live 3D model from OpenStreetMap, with a guided tour of its sights.
// The time is Dresden's, read from the clock on every frame; the sky, the weather and the sun are Dresden's now; the
// Elbe rises and falls with the gauge at the Augustusbrücke; trams and cars run on the real lines and streets, the
// steamers from spring to autumn; the Striezelmarkt stands on the Altmarkt in Advent.
// URL options: ?t=ISO ?speed=n ?focus=n ?pin ?wx=… ?cam=x,y,z,lx,ly,lz ?fx=0 ?grab ?pegel=cm ?webtest
import { THREE, Q, num, now, smooth, scene, camera, composer, updateSky, sunDir, sunL, moonL, WX } from './base.js';
import { CITY, updateCity, STATS, MW } from './city.js';
import { SECTIONS } from './sections.js';
import { startHud } from './hud.js';

// ---------------------------------------------------------------------------------------------- Dresden time
const FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
let offMs = 0, offAt = -1e15;
function ddOffset(ms) {   // local Dresden time minus UTC, refreshed every minute (summer time changes)
  if (Math.abs(ms - offAt) > 6e4) {
    const p = Object.fromEntries(FMT.formatToParts(new Date(ms)).map((x) => [x.type, +x.value]));
    offMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; offAt = ms;
  }
  return offMs;
}

// ---------------------------------------------------------------------------------------------- the tour and the camera's path
// The sections follow one another in a fixed loop; in each the camera stands on its own arc round the place (cam: centre
// c, bearing a ± arc, distance r, height h, looking at height y), and between them it flies on a curve that rises over
// the roofs on the long legs. Everything is a function of the time in the loop, so the path is the same every round.
const F0 = num('focus', 0), CAM = Q.has('cam') ? Q.get('cam').split(',').map(Number) : null;
export const state = { section: SECTIONS[0], index: 0, ft: 0, ms: 0, t: 0, sun: null, moon: null, weather: null, offset: 0, dur: 16,
  trams: STATS.trams, tramKm: STATS.tramKm, market: null, steamers: null };
const DUR = SECTIONS.map((x) => x.dur || 16), START = DUR.map((_, k) => DUR.slice(0, k).reduce((a, x) => a + x, 0));
const TOUR = START[START.length - 1] + DUR[DUR.length - 1], SEC_START = START[F0 % SECTIONS.length];
function hold(k, u) {
  const cs = SECTIONS[k].cam, c = cs.c, a = cs.a + (cs.arc || 0) * (u * 2 - 1);
  return { p: new THREE.Vector3(c[0] + Math.cos(a) * cs.r, cs.h, c[1] + Math.sin(a) * cs.r), l: new THREE.Vector3(c[0], cs.y, c[1]) };
}
const LEG = SECTIONS.map((_, k) => {
  const a = hold((k + SECTIONS.length - 1) % SECTIONS.length, 1), b = hold(k, 0), d = a.p.distanceTo(b.p), top = Math.max(a.p.y, b.p.y) + Math.min(520, d * 0.2);
  return { a, b, T: Math.min(DUR[k] * 0.5, Math.max(2.2, 1.6 + d / 380)), P1: a.p.clone().lerp(b.p, 0.25).setY(top), P2: a.p.clone().lerp(b.p, 0.75).setY(top) };
});
const path = { p: new THREE.Vector3(), l: new THREE.Vector3() };
function camAt(k, tt) {
  const g = LEG[k];
  if (tt >= g.T) { const h = hold(k, (tt - g.T) / (DUR[k] - g.T)); path.p.copy(h.p); path.l.copy(h.l); return path; }
  const s = tt / g.T, e = s * s * s * (s * (6 * s - 15) + 10), v = 1 - e;
  path.p.set(0, 0, 0).addScaledVector(g.a.p, v * v * v).addScaledVector(g.P1, 3 * v * v * e).addScaledVector(g.P2, 3 * v * e * e).addScaledVector(g.b.p, e * e * e);
  path.l.copy(g.a.l).lerp(g.b.l, Math.min(1, e * 1.25));   // it turns towards where it is going
  return path;
}

// ---------------------------------------------------------------------------------------------- frame
// The sun's shadow box follows the place the camera looks at, sized to what the camera sees of it.
const FPS = num('fps', 30), look = new THREE.Vector3();
let last = 0, prevT = null;
function frame(tp, manual) {
  if (!manual) requestAnimationFrame(frame);
  if (tp - last < 1000 / FPS - 2) return; last = tp;
  const t = tp / 1000, dt = prevT === null ? 0 : Math.min(0.1, t - prevT); prevT = t;
  const ms = now();
  const sky = updateSky(t, dt, ms, state), e = sunDir.y;
  scene.fog.density *= 0.6;   // the views here reach over kilometres: a thinner haze than London's
  const lights = smooth(0.12, -0.03, e) + 0.35 * smooth(0.25, 0.05, e) * Math.pow(sky.W.cover, 2);
  state.sun = sky.S; state.moon = sky.M; state.ms = ms; state.t = t; state.offset = ddOffset(ms);
  const info = updateCity(t, ms, Math.min(1, lights), scene.fog);
  state.market = info.market; state.steamers = info.steamers;

  let tt = (t + SEC_START) % TOUR, i = 0;
  while (tt >= DUR[i]) { tt -= DUR[i]; i++; }
  if (Q.has('pin')) { i = (window.__focus ?? F0) % SECTIONS.length; tt = t % DUR[i]; }   // tests: stay on the section ?focus= names
  state.section = SECTIONS[i]; state.index = i; state.ft = tt; state.dur = DUR[i];
  const cp = camAt(i, tt);
  const cq = window.__cam || CAM;   // tests may set window.__cam
  if (cq) { camera.position.set(cq[0], cq[1], cq[2]); look.set(cq[3], cq[4], cq[5]); }
  else { camera.position.copy(cp.p); look.copy(cp.l); }
  camera.lookAt(look);
  { const nr = Math.max(2, Math.min(120, (camera.position.y - 150) * 0.07)); if (Math.abs(camera.near - nr) > 0.5) { camera.near = nr; camera.updateProjectionMatrix(); } }   // high up (the river's plan view) a near plane of 2 m leaves the depth too coarse: bridge decks and roads flicker
  const span = Math.min(700, Math.max(160, camera.position.distanceTo(look) * 0.8));
  for (const L of [sunL, moonL]) {
    const dir = L === sunL ? sunDir : L.position.clone().normalize();
    L.target.position.copy(look); L.position.copy(look).addScaledVector(dir, 800);
    const c = L.shadow.camera; if (c.right !== span) { Object.assign(c, { left: -span, right: span, top: span, bottom: -span, far: 2000 }); c.updateProjectionMatrix(); }
  }
  composer.render();
  hud(t, dt);
}
const hud = startHud({ state, camera, CITY, SECTIONS, WX, MW });
if (Q.has('grab')) { window.__frame = (tp) => { last = -1e9; frame(tp, true); }; window.__state = state; window.__dbg = { composer, scene, camera }; }
requestAnimationFrame(frame);
