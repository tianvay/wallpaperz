// Mocha Big Ben: the Elizabeth Tower as a live, exploded 3D model in Westminster.
// The four dials show the real time in London, the pendulum beats every two seconds, the Westminster Quarters and the
// hour are struck when they really are (hammers, ripples in the air), the Ayrton Light burns when Parliament sits
// (its calendar, live), the London Eye turns once in 30 minutes, and the sky is London's sky now.
// URL options: ?t=ISO ?speed=n ?focus=n ?wx=… ?cam=x,y,z,lx,ly,lz ?fx=0 ?hd=1 ?grab ?ayrton=1|0
import { THREE, A, Q, num, now, rad, P, mix, smooth, scene, camera, composer, renderer, cur, sunDir, updateSky, WX } from './base.js';
import { buildTower, M, DIAL_Y, BELL_Y, FACES, onFace } from './tower.js';
import { WEST, updateCity, RIVER } from './city.js';
import { SECTIONS } from './sections.js';
import { startHud } from './hud.js';

// ---------------------------------------------------------------------------------------------- the tower in its place
const parts = buildTower();
for (const id in parts) WEST.add(parts[id]);
// how far each part floats in the exploded view (metres up, and for the dials: out of the wall), and when it starts
export const LAYERS = {
  schaft: { lift: 0, delay: 0 }, uhrwerk: { lift: 7, delay: 0.05 }, uhrstube: { lift: 24, delay: 0.1 }, ziffer: { lift: 24, out: 7, delay: 0.1 },
  glocken: { lift: 30, delay: 0.2 }, glockenstube: { lift: 44, delay: 0.25 }, dach: { lift: 54, delay: 0.3 }, ayrton: { lift: 62, delay: 0.36 }, spitze: { lift: 70, delay: 0.42 },
};
for (const id in LAYERS) Object.assign(LAYERS[id], { cur: 0, focus: 0, group: parts[id] });

// ---------------------------------------------------------------------------------------------- London time
const LFMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
let offMs = 0, offAt = -1e15;
export function londonOffset(ms) {   // local London time minus UTC, refreshed every minute (summer time changes)
  if (Math.abs(ms - offAt) > 6e4) {
    const p = Object.fromEntries(LFMT.formatToParts(new Date(ms)).map((x) => [x.type, +x.value]));
    offMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; offAt = ms;
  }
  return offMs;
}

// ---------------------------------------------------------------------------------------------- the chimes
// Westminster Quarters: five changes on the four quarter bells (1 G#, 2 F#, 3 E, 4 B); each change three crotchets
// and a minim. :15 change 1; :30 changes 2, 3; :45 changes 4, 5, 1; the hour changes 2, 3, 4, 5, ending before the
// first stroke of Big Ben, which marks the hour to the second.
const CH = [[1, 2, 3, 4], [3, 1, 2, 4], [3, 2, 1, 3], [1, 3, 2, 4], [4, 2, 1, 3]];
const PLAN = { 15: [0], 30: [1, 2], 45: [3, 4, 0], 0: [1, 2, 3, 4] };
const BEAT = 0.95, CHANGE = 5 * BEAT, STRIKE = 4.6;
function quarterEvents(startMs, changes, out) {
  changes.forEach((c, j) => CH[c].forEach((bell, k) => out.push({ t: startMs + (j * CHANGE + k * BEAT) * 1000, bell, change: c, note: k })));
}
let evCache = { key: -1, list: [] };
export function chimeEvents(ms) {   // all strikes in the hour round now (UTC ms), sorted
  const off = londonOffset(ms), lh = Math.floor((ms + off) / 36e5), key = lh;
  if (evCache.key === key) return evCache.list;
  const list = [];
  for (const h of [lh - 1, lh, lh + 1]) {
    const H = h * 36e5 - off, hour12 = ((h % 24) + 23) % 12 + 1;
    for (const q of [15, 30, 45]) quarterEvents(H + q * 6e4, PLAN[q], list);
    const pre = PLAN[0].length * CHANGE + 2;
    quarterEvents(H - pre * 1000, PLAN[0], list);
    for (let k = 0; k < hour12; k++) list.push({ t: H + k * STRIKE * 1000, bell: 0, strike: k + 1, of: hour12 });
  }
  list.sort((a, b) => a.t - b.t);
  evCache = { key, list };
  return list;
}

// ---------------------------------------------------------------------------------------------- the Ayrton Light
// It burns when Parliament sits after dark. The sitting days come from the Parliament calendar (whatson-api, open
// to any page); when a day's sitting ends is estimated from the usual hours (or the Lords' estimated rising time).
export const AYR = { day: '', sitting: null, end: null, start: null, src: '', busy: false };
const ENDS = { 1: [14.5, 22.5], 2: [11.5, 19.5], 3: [11.5, 19.5], 4: [9.5, 17.5], 5: [9.5, 14.5] };
async function loadSittings(dayStr) {
  if (AYR.busy) return; AYR.busy = true;
  try {
    const u = `https://whatson-api.parliament.uk/calendar/events/list.json?queryParameters.startDate=${dayStr}&queryParameters.endDate=${dayStr}`;
    const list = await fetch(u, { signal: AbortSignal.timeout(20000) }).then((r) => r.json());
    const ch = list.filter((e) => e.Type === 'Main Chamber' && (e.House === 'Commons' || e.House === 'Lords'));
    const wd = new Date(dayStr + 'T12:00:00Z').getUTCDay(), [s0, e0] = ENDS[wd] || [9.5, 14.5];
    let end = ch.some((e) => e.House === 'Commons') ? e0 : 0;
    const rise = ch.find((e) => e.Category === 'Estimated rising time' && /^\d/.test(e.StartTime || ''));
    if (rise) { const [h, m] = rise.StartTime.split(':').map(Number); end = Math.max(end, h + m / 60); }
    else if (ch.some((e) => e.House === 'Lords')) end = Math.max(end, 22);
    Object.assign(AYR, { day: dayStr, sitting: ch.length > 0, start: s0, end, src: 'Parlamentskalender' });
  } catch (e) { AYR.src = 'keine Verbindung'; AYR.failAt = Date.now(); }
  AYR.busy = false;
}

// ---------------------------------------------------------------------------------------------- sound in the air
// every stroke sends a ring out from the belfry: lavender for the quarter bells, peach for Big Ben
const rings = [];
for (let i = 0; i < 18; i++) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 160), new THREE.MeshBasicMaterial({ color: P.peach, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
  m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 5; WEST.add(m); rings.push({ m, born: -1e9, big: false });
}
let ringI = 0;
function ring(t, big) { const r = rings[ringI++ % rings.length]; r.born = t; r.big = big; r.m.material.color.copy(big ? P.peach : P.lav); r.m.visible = true; }

// ---------------------------------------------------------------------------------------------- state for the HUD
export const FOCUS = 10;
const F0 = num('focus', 0), CAM = Q.has('cam') ? Q.get('cam').split(',').map(Number) : null;
export const state = { section: SECTIONS[0], index: 0, ft: 0, explode: 0, ms: 0, t: 0, sun: null, moon: null, weather: null, chime: null, lastEv: null, nextEv: null,
  hourMoment: 0, ayrton: AYR, lit: false, offset: 0 };
const BELLS = parts.glocken.userData.bells, MV = parts.uhrwerk.userData, DIALS = parts.ziffer.userData.dials;
const tmpV = new THREE.Vector3(), camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
let camCx = 0, camCz = 0, camA = 0.6, camH = 50, camInit = false;
const SEC_START = SECTIONS.slice(0, F0 % SECTIONS.length).reduce((a, x) => a + (x.dur || FOCUS), 0), SEC_TOTAL = SECTIONS.reduce((a, x) => a + (x.dur || FOCUS), 0);
let ex = 0, hourK = 0, lastT = null, lastMs = null, camR = 170, camY = 48, lookY = 50, goAngle = 0, chimeAngle = 0, strikeAngle = 0;

// ---------------------------------------------------------------------------------------------- frame
const FPS = num('fps', 30);
let last = 0, prevT = null;
function frame(tp, manual) {
  if (!manual) requestAnimationFrame(frame);
  if (tp - last < 1000 / FPS - 2) return; last = tp;
  const t = tp / 1000, dt = prevT === null ? 0 : Math.min(0.1, t - prevT); prevT = t;
  const ms = now();
  const sky = updateSky(t, dt, ms, state), e = sunDir.y;
  const lights = smooth(0.12, -0.03, e) * (1 - 0.0) + 0.35 * smooth(0.25, 0.05, e) * Math.pow(sky.W.cover, 2);
  state.sun = sky.S; state.moon = sky.M; state.ms = ms; state.t = t;
  const off = londonOffset(ms); state.offset = off;

  // the dials: London time; the going train lets the hands move on every two seconds
  const local = (ms + off) / 1000, step = Math.floor(local / 2) * 2, secs = ((step % 60) + 60) % 60;
  const mins = (Math.floor(step / 60) % 60 + 60) % 60 + secs / 60, hrs = (Math.floor(step / 3600) % 12 + 12) % 12 + mins / 60;
  for (const d of DIALS) { d.min.rotation.z = -mins / 60 * Math.PI * 2; d.hour.rotation.z = -hrs / 12 * Math.PI * 2; }
  parts.ziffer.userData.dialMat.emissiveIntensity = 1.5 * lights;
  // pendulum: 4 s for a full swing, phase from the clock
  const ph = (ms % 4000) / 4000 * Math.PI * 2;
  MV.pend.rotation.z = 0.03 * Math.sin(ph);
  const escK = Math.min(1, ((ms % 2000) / 2000) * 12);   // a quick step every two seconds, then rest
  MV.esc.rotation.z = -(Math.floor(ms / 2000) + escK) * Math.PI / 3;

  // the chimes
  const evs = chimeEvents(ms);
  let lastEv = null, nextEv = null;
  for (const ev of evs) { if (ev.t <= ms) lastEv = ev; else { nextEv = ev; break; } }
  state.lastEv = lastEv; state.nextEv = nextEv;
  if (lastMs !== null && ms > lastMs && ms - lastMs < 5000) for (const ev of evs) if (ev.t > lastMs && ev.t <= ms) ring(t, ev.bell === 0);
  lastMs = ms;
  const ringing = { chime: false, strike: false };
  for (let b = 0; b < 5; b++) {
    const B = BELLS[b === 0 ? 0 : b];
    let prev = null, next = null;
    for (const ev of evs) if (ev.bell === b) { if (ev.t <= ms) prev = ev; else { next = ev; break; } }
    const since = prev ? (ms - prev.t) / 1000 : 99, until = next ? (next.t - ms) / 1000 : 99;
    // the hammer is drawn back before its stroke and falls onto the sound bow
    let a = 0.42 + 0.35 * smooth(0.9, 0.12, until);                      // drawn back as its stroke comes
    if (until < 0.12) a = 0.77 * until / 0.12;                           // and falls
    if (since < 0.6) a = Math.min(a, 0.42 * smooth(0.0, 0.6, since));    // back to rest after the blow
    B.piv.rotation.z = B.dir.x * a;
    const amp = since < 6 ? Math.exp(-since * 1.4) : 0;
    B.mesh.rotation.z = 0.006 * amp * Math.sin(since * 45); B.mesh.rotation.x = 0.004 * amp * Math.cos(since * 38);
    if (since < 2 || until < 1) { if (b === 0) ringing.strike = true; else ringing.chime = true; }
  }
  state.chime = ringing;
  goAngle = Math.floor(ms / 2000) * 0.02;
  chimeAngle += (ringing.chime ? 1 : 0) * dt * 1.2; strikeAngle += (ringing.strike ? 1 : 0) * dt * 1.2;
  for (const g of MV.gears) { const a = (g.train === 'go' ? goAngle : g.train === 'chime' ? chimeAngle : strikeAngle) * g.speed; if (g.axis === 'y') g.m.rotation.y = a; else g.m.rotation.z = a; }
  for (const f of MV.flies) { f.spin += ((ringing[f.train === 'chime' ? 'chime' : 'strike'] ? 14 : 0) - f.spin) * Math.min(1, dt * 2); f.f.rotation.y += f.spin * dt; }

  // the Ayrton Light: today's sittings, from the Parliament calendar
  const lday = new Date(ms + off).toISOString().slice(0, 10), lhour = ((ms + off) / 36e5) % 24;
  if (AYR.day !== lday && !AYR.busy && (!AYR.failAt || Date.now() - AYR.failAt > 10 * 6e4)) loadSittings(lday);
  const forced = Q.get('ayrton');
  const sittingNow = AYR.day === lday && AYR.sitting && lhour >= AYR.start && lhour < AYR.end;
  const lit = forced ? forced === '1' : !!(sittingNow && sky.S.alt < -0.5);
  state.lit = lit; state.sittingNow = !!sittingNow;
  const ay = parts.ayrton.userData.light; ay.intensity += ((lit ? 60 : 0) - ay.intensity) * Math.min(1, dt * 2);
  M.lantern.emissiveIntensity = ay.intensity / 60 * 3 + 0.05;

  // lights of the city and the floodlit stone
  for (const m of [M.stone, M.ashlar, M.plain]) m.userData.U.glow.value = 0.42 * lights;
  M.roof.userData.U.glow.value = 0.15 * lights; M.window.emissiveIntensity = 0.8 * lights;
  const cityInfo = updateCity(t, ms, lights, scene.fog); state.eye = cityInfo.eye; state.tide = cityInfo.tide;

  // the story: sections take turns; layers float apart for the inside parts
  let tt = (t + SEC_START) % SEC_TOTAL, i = 0;
  while (tt >= (SECTIONS[i].dur || FOCUS)) { tt -= SECTIONS[i].dur || FOCUS; i++; }
  if (Q.has('pin')) { i = F0 % SECTIONS.length; tt = t % (SECTIONS[i].dur || FOCUS); }   // tests: stay on the section ?focus= names
  const sec = SECTIONS[i];
  state.section = sec; state.index = i; state.ft = tt; state.dur = sec.dur || FOCUS;
  // the hour: from half a minute before until the last stroke, everything comes together and we look at the belfry
  const nextHour = Math.ceil((ms + off) / 36e5) * 36e5 - off, prevHour = nextHour - 36e5;
  const strikesLast = ((((Math.round((prevHour + off) / 36e5)) % 24) + 23) % 12 + 1) * STRIKE;
  const hm = (nextHour - ms < 30000) || (ms - prevHour < (strikesLast + 3) * 1000);
  hourK += ((hm && !CAM ? 1 : 0) - hourK) * Math.min(1, dt * 0.6); state.hourMoment = hourK;
  ex += ((sec.explode && hourK < 0.2 ? 1 : 0) - ex) * Math.min(1, dt * 0.5); state.explode = ex;
  for (const id in LAYERS) {
    const L = LAYERS[id], k = smooth(L.delay, L.delay + 0.55, ex);
    L.cur = k; L.group.position.y = L.lift * k;
    if (L.out) for (const d of DIALS) d.out.position.z = 6 + 0.32 + L.out * k;
    L.focus += (((sec.layers || []).includes(id) ? 1 : 0) - L.focus) * Math.min(1, dt * 3);
  }
  // sound rings
  for (const r of rings) {
    const age = t - r.born, life = r.big ? 6 : 3.5;
    if (age > life) { r.m.visible = false; continue; }
    const s = 7 + age * (r.big ? 55 : 40); r.m.scale.set(s, s, s);
    r.m.position.set(0, BELL_Y + 1 + LAYERS.glocken.lift * LAYERS.glocken.cur, 0);
    r.m.material.opacity = (1 - age / life) * (r.big ? 0.7 : 0.45);
  }

  // camera: a slow circle round the tower; each section has its own distance and height, the exploded view stands
  // back. The sections out in Westminster circle their own centre (cam.c) or swing to and fro about one bearing (cam.a)
  // so the camera stays over the river, at a set height (cam.h)
  const ang = (t / 420) * Math.PI * 2 + 0.6;
  const cs = sec.cam || (sec.explode ? { r: 300, y: 88 } : { r: 175, y: 50 });
  let r = cs.r, ly = cs.y;
  if (sec.explode) { r = 175 + (r - 175) * ex; ly = 50 + (ly - 50) * ex; }   // close-ups of the inside wait until the parts are apart
  r = r + (78 - r) * hourK; ly = ly + (BELL_Y + 2 - ly) * hourK;
  const k = camInit ? Math.min(1, dt * 0.45) : 1;
  const cx = (cs.c ? cs.c[0] : 0) * (1 - hourK), cz = (cs.c ? cs.c[1] : 0) * (1 - hourK);
  camCx += (cx - camCx) * k; camCz += (cz - camCz) * k;
  camR += (r - camR) * k; lookY += (ly - lookY) * k;
  const wantA = cs.a !== undefined && hourK < 0.5 ? cs.a + (cs.arc || 0) * Math.sin(t / 45 * Math.PI * 2) : ang;
  let dA = wantA - camA; dA = Math.atan2(Math.sin(dA), Math.cos(dA)); camA += dA * (camInit ? Math.min(1, dt * 0.8) : 1);
  const autoH = Math.max(8, lookY - 10 + camR * 0.1 + 12 * smooth(120, 40, camR));   // close-ups look slightly down
  const wantH = cs.h !== undefined ? cs.h + (autoH - cs.h) * hourK : autoH;
  camH += (wantH - camH) * k; camInit = true;
  if (CAM) { camera.position.set(CAM[0], CAM[1], CAM[2]); camera.lookAt(CAM[3], CAM[4], CAM[5]); }
  else {
    wantLook.set(camCx, lookY, camCz); WEST.localToWorld(wantLook);
    wantPos.set(camCx + Math.cos(camA) * camR, camH, camCz + Math.sin(camA) * camR); WEST.localToWorld(wantPos);
    camera.position.copy(wantPos); camera.lookAt(wantLook);
  }
  composer.render();
  hud(t, dt);
}
const hud = startHud({ state, LAYERS, parts, camera, WEST, SECTIONS, FOCUS, WX, P, chimeEvents, CH, BELL_Y, DIAL_Y });
if (Q.has('grab')) { window.__frame = (tp) => { last = -1e9; frame(tp, true); }; window.__state = state; window.__dbg = { M, composer, scene, camera }; }
requestAnimationFrame(frame);
