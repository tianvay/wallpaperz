// hud.js: the cyber HUD over the 3D scene (a 2D canvas on top), on a 2560 x 1440 design grid scaled to the
// screen's height. Panels keep to the edges, labels follow their parts through the 3D projection.
import * as THREE from 'three';
import { LAT, LON, riseSet } from './astro.js';
import { WEB } from './live.js';
import { RAIL } from './city.js';

const PAL = { rosewater: '#f5e0dc', pink: '#f5c2e7', mauve: '#cba6f7', red: '#f38ba8', peach: '#fab387', yellow: '#f9e2af', green: '#a6e3a1',
  teal: '#94e2d5', sky: '#89dceb', sapphire: '#74c7ec', blue: '#89b4fa', lavender: '#b4befe', text: '#cdd6f4', subtext1: '#bac2de', subtext0: '#a6adc8',
  overlay2: '#9399b2', overlay1: '#7f849c', overlay0: '#6c7086', surface2: '#585b70', surface1: '#45475a', surface0: '#313244', base: '#1e1e2e', mantle: '#181825', crust: '#11111b' };
const rgba = (c, a) => { const h = (PAL[c] || c).slice(1); return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`; };
const FONT = '"Cascadia Mono","Cascadia Code",Consolas,monospace';
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
const pad = (n) => String(n).padStart(2, '0');
const de = (n, d = 0) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const DIR8 = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
const deg = (v) => `${Math.round(v) < 0 ? '−' : ''}${Math.abs(Math.round(v))}°`;
const LON_DAY = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/London', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const LON_HM = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const LOC_HM = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const NOTE = ['', 'GIS', 'FIS', 'E', 'H'], PITCH = [0, 4, 3, 2, 0];   // staff steps: G#4 F#4 E4 B3
const hm = (h) => `${pad(Math.floor(h))}:${pad(Math.round((h % 1) * 60))}`;

export function startHud({ state, LAYERS, parts, camera, WEST, SECTIONS, FOCUS, WX, chimeEvents, CH, BELL_Y, DIAL_Y }) {
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block;pointer-events:none';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  let S = 1, W = 2560;
  const resize = () => { const dpr = devicePixelRatio || 1; cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr); S = cv.height / 1440; W = cv.width / S; };
  addEventListener('resize', resize); resize();

  const font = (px, w = 400) => { ctx.font = `${w} ${px}px ${FONT}`; };
  function txt(s, x, y, c, px = 18, w = 400, al = 'left', a = 1) { font(px, w); ctx.textAlign = al; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = rgba(c, a); ctx.fillText(s, x, y); return ctx.measureText(s).width; }
  function wrap(s, px, maxW) { font(px); const out = []; let line = ''; for (const w of s.split(' ')) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; }
  function panel(x, y, w, h, title, a = 1) {
    const k = 14; ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - k); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + k); ctx.closePath();
    ctx.fillStyle = rgba('crust', 0.62 * a); ctx.fill(); ctx.strokeStyle = rgba('lavender', 0.28 * a); ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = rgba('lavender', 0.85 * a); ctx.fillRect(x + k, y - 1.5, 60, 3); ctx.fillRect(x + w - 3, y + h - k - 40, 3, 40);
    if (title) { txt(title, x + 22, y + 34, 'lavender', 17, 600, 'left', 0.9 * a); ctx.fillStyle = rgba('lavender', 0.18 * a); ctx.fillRect(x + 22, y + 46, w - 44, 1.2); }
  }
  function brackets(x0, y0, x1, y1, c, a, len = 24) {
    ctx.strokeStyle = rgba(c, a); ctx.lineWidth = 3.5; ctx.beginPath();
    for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { ctx.moveTo(x, y + sy * len); ctx.lineTo(x, y); ctx.lineTo(x + sx * len, y); }
    ctx.stroke();
  }
  const rule = (x, y, w, a = 0.18) => { ctx.fillStyle = rgba('lavender', a); ctx.fillRect(x, y, w, 1.2); };

  // 3D -> design grid
  const v = new THREE.Vector3(), camDir = new THREE.Vector3();
  function project(p) { v.copy(p).project(camera); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * 1440, ok: v.z < 1 && v.z > -1 }; }
  function local(x, y, z) { return WEST.localToWorld(new THREE.Vector3(x, y, z)); }
  const lift = (id) => (id && LAYERS[id] ? LAYERS[id].lift * LAYERS[id].cur : 0);
  function facingDial() {   // the dial whose face looks most towards the camera
    let best = null, bd = -2;
    for (const d of parts.ziffer.userData.dials) { d.out.getWorldDirection(camDir); const to = camera.position.clone().sub(d.out.getWorldPosition(new THREE.Vector3())).normalize(); const k = camDir.dot(to); if (k > bd) { bd = k; best = d; } }
    return best;
  }
  function anchorOf(sec) {
    if (sec.anchor === 'dial' || sec.anchor === 'ins') { const d = facingDial(); return d.out.localToWorld(new THREE.Vector3(sec.anchor === 'ins' ? 3.6 : 2.4, sec.anchor === 'ins' ? -5.05 : 2.4, 0.4)); }
    const id = sec.layers ? sec.layers[0] : null;
    return local(sec.anchor[0], sec.anchor[1] + lift(id), sec.anchor[2]);
  }
  const box = new THREE.Box3(), corners = [...Array(8)].map(() => new THREE.Vector3());
  function screenBox(ids) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const id of ids) {
      box.setFromObject(parts[id]); if (box.isEmpty()) continue;
      let k = 0; for (const X of [box.min.x, box.max.x]) for (const Y of [box.min.y, box.max.y]) for (const Z of [box.min.z, box.max.z]) corners[k++].set(X, Y, Z);
      for (const c of corners) { const p = project(c); if (!p.ok) continue; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    }
    return x0 < x1 ? [x0, y0, x1, y1] : null;
  }

  // ------------------------------------------------------------------------------------------ live text
  function countdown(sec) { sec = Math.max(0, Math.floor(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60; return h ? `${h} h ${pad(m)} min` : `${pad(m)}:${pad(s)}`; }
  const lightText = () => {
    const A = state.ayrton, L = state.parl;
    if (L) {
      const who = L.commons.sitting && L.lords.sitting ? 'BEIDE HÄUSER TAGEN' : L.commons.sitting ? 'UNTERHAUS TAGT' : L.lords.sitting ? 'OBERHAUS TAGT' : '';
      if (state.lit) return [`LEUCHTET · ${who}`, 'yellow'];
      return [who ? `AUS · ${who} BEI TAGESLICHT` : 'AUS · KEINE SITZUNG', who ? 'subtext0' : 'overlay1'];
    }
    if (!A.day) return [A.src === 'keine Verbindung' ? 'KALENDER NICHT ERREICHBAR' : 'KALENDER WIRD GELADEN', 'overlay1'];
    if (state.lit) return ['LEUCHTET · PARLAMENT TAGT', 'yellow'];
    if (!A.sitting) return ['AUS · HEUTE KEINE SITZUNG', 'overlay1'];
    if (state.sittingNow) return ['AUS · SITZUNG BEI TAGESLICHT', 'subtext0'];
    return [`AUS · SITZUNG ≈ ${hm(A.start)}–${hm(A.end)}`, 'subtext0'];
  };
  const LON_HM2 = (ms) => LON_HM.format(new Date(ms));
  const WDAY = (t) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'numeric' }).format(new Date(t));
  function liveSection(sec) {
    if (sec.live === 'ayrton') {
      const [s] = lightText(), A = state.ayrton;
      return { ...sec, data: [['STATUS', s], ['QUELLE', state.parl ? 'Live-Anzeige des Parlaments' : A.sitting ? `${A.src} · Ende geschätzt` : A.src || '–']] };
    }
    if (sec.live === 'parlament') {
      const A = state.ayrton, L = state.parl;
      const now = (H) => H.sitting ? `tagt · ${(H.text || '').slice(0, 34)}` : 'tagt nicht';
      if (L) return { ...sec, data: [['UNTERHAUS', now(L.commons)], ['OBERHAUS', now(L.lords)], ['GRUNDFLÄCHE', '112.476 m² · 1.100 Räume']] };
      const s = !A.day ? 'Kalender wird geladen' : !A.sitting ? 'heute keine Sitzung' : state.sittingNow ? `tagt jetzt · bis ≈ ${hm(A.end)}` : `Sitzung ≈ ${hm(A.start)}–${hm(A.end)}`;
      return { ...sec, data: [['UNTERHAUS', s], ['GRUNDFLÄCHE', '112.476 m² · 1.100 Räume']] };
    }
    if (sec.live === 'bridge') {
      const T = state.tide;
      const lv = T && T.level !== null ? `${T.level < 0 ? '−' : '+'}${de(Math.abs(T.level), 2)} m NN · ${T.rising ? 'steigend ▲' : 'fallend ▼'}` : 'wird geladen …';
      const nx = T && T.next ? `${T.next.high ? 'Hochwasser' : 'Niedrigwasser'} ≈ ${LON_HM2(T.next.t)}` : '–';
      return { ...sec, data: [['PEGEL WESTMINSTER', lv], ['NÄCHSTE TIDE', nx], ['BAUWERK', '7 Bögen · ≈ 250 × 26 m']] };
    }
    if (sec.live === 'themse') {
      const T = state.tide;
      const lv = T && T.level !== null ? `${T.level < 0 ? '−' : '+'}${de(Math.abs(T.level), 2)} m NN · ${T.rising ? 'Flut ▲' : 'Ebbe ▼'}` : 'wird geladen …';
      const nx = T && T.next ? `${T.next.high ? 'Hochwasser' : 'Niedrigwasser'} ≈ ${LON_HM2(T.next.t)}` : '–';
      return { ...sec, data: [['PEGEL WESTMINSTER', lv], ['NÄCHSTE TIDE', nx], ['QUELLE', 'Environment Agency · live']] };
    }
    if (sec.live === 'shard') {
      const S = WEB.shard;
      if (!S) return { ...sec, data: [['AUSSICHT HEUTE', 'Öffnungszeiten nur in der App'], ['QUELLE', 'theviewfromtheshard.com']] };
      return { ...sec, data: [['AUSSICHT HEUTE', S.closed ? 'geschlossen' : S.hours ? `${hm(S.hours[0])}–${hm(S.hours[1])} · Etage 68–72` : '–'], ['SONNE GEHT UNTER', S.sunset ? `${S.sunset} · vom Skydeck aus` : '–'], ['QUELLE', 'theviewfromtheshard.com · live']] };
    }
    if (sec.live === 'tate' || sec.live === 'globe') {
      const W = WEB[sec.live], list = W ? (W.shows || W.plays || []) : null, cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
      const until = (u) => typeof u === 'number' ? new Date(u * 864e5).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : u.replace(/\b(\d{4})\b/, '').trim();
      const head = sec.live === 'tate' ? 'AUSSTELLUNGEN JETZT' : 'HEUTE IM PROGRAMM';
      if (!list) return { ...sec, data: [[head, 'nur in der App']] };
      if (!list.length) return { ...sec, data: [[head, sec.live === 'tate' ? 'keine gefunden' : 'heute keine Vorstellung']] };
      return { ...sec, data: list.slice(0, 3).map((x, i) => [i ? '' : head, `${cut(x.title, 30)} · bis ${until(x.until)}${x.venue === 'Playhouse' ? ' · Playhouse' : ''}`]) };
    }
    if (sec.live === 'tower') {
      // the Ceremony of the Keys: every night at 21:53, the gates locked by 22:00
      const lt = new Date(state.ms + state.offset), min = lt.getUTCHours() * 60 + lt.getUTCMinutes(), at = 21 * 60 + 53;
      const d = at - min, st = min >= at && min < 22 * 60 ? 'läuft gerade' : d > 0 ? `heute 21:53 · in ${d >= 60 ? `${Math.floor(d / 60)} h ` : ''}${d % 60} min` : 'morgen 21:53';
      return { ...sec, data: [['SCHLÜSSELZEREMONIE', st], ['DAUER', '≈ 7 min · bis die Tore zu sind']] };
    }
    if (sec.live === 'towerbridge') {
      const L = state.lifts; if (!L) return sec;
      const n = L.next, dirs = { up: 'flussaufwärts', down: 'flussabwärts' };
      const when = n ? `${new Date(n.at + state.offset).toISOString().slice(0, 10) === new Date(state.ms + state.offset).toISOString().slice(0, 10) ? 'heute' : WDAY(n.at)} ${n.t}` : '';
      const st = L.k > 0.02 ? `Klappen offen · ${n ? n.vessel : ''}` : !L.ok ? 'Hebezeiten nur in der App' : n ? `${when} · ${n.vessel}` : 'keine Hebung angemeldet';
      return { ...sec, data: [['NÄCHSTE HEBUNG', st], ...(n && L.k <= 0.02 ? [['SCHIFF', `${n.kind} · ${dirs[n.dir] || ''}`]] : []), ['HEUTE', L.ok ? `${L.today} Hebung${L.today === 1 ? '' : 'en'} angemeldet` : '–'], ['QUELLE', 'towerbridge.org.uk · kurzfristig änderbar']] };
    }
    if (sec.live === 'trafalgar') {
      // the Oslo tree: from the first Thursday of December (switch-on 18:00) to 5 January; the fountains run most days
      const lt = new Date(state.ms + state.offset), mo = lt.getUTCMonth() + 1, d = lt.getUTCDate(), h = lt.getUTCHours() + lt.getUTCMinutes() / 60;
      const d1 = new Date(Date.UTC(lt.getUTCFullYear(), 11, 1)), thu = 1 + ((4 - d1.getUTCDay() + 7) % 7);
      const tree = (mo === 12 && (d > thu || (d === thu && h >= 18))) || (mo === 1 && d <= 5) ? 'steht · Geschenk aus Oslo, seit 1947'
        : mo === 12 ? `ab ${thu}. Dezember, 18 Uhr` : mo === 1 ? 'wieder ab Dezember' : `ab dem ersten Donnerstag im Dezember`;
      return { ...sec, data: [['WEIHNACHTSBAUM', tree], ['BRUNNEN', h >= 23 || h < 7 ? 'nachts meist abgestellt*' : 'Fontänen bis 24 m möglich · LED-Licht'], ['VIERTER SOCKEL', 'nächstes Werk 2028: Andra Ursuța'], ['* SCHÄTZUNG', 'feste Zeiten nicht veröffentlicht']] };
    }
    if (sec.live === 'stmartin') {
      const lt = new Date(state.ms + state.offset), wd = lt.getUTCDay(), h = lt.getUTCHours();
      const st = wd === 0 && h === 9 ? 'läuten gerade' : wd === 0 && h < 9 ? 'heute 9–10 Uhr' : `Sonntag 9–10 Uhr`;
      return { ...sec, data: [['GELÄUT', st], ['TENOR', '1.486 kg · in D'], ['UHR', 'vier Zifferblätter · Londoner Zeit']] };
    }
    if (['kingsx', 'nine', 'barlow', 'stpancras'].includes(sec.live)) {
      // the next trains: the timetable of the day, with the running information where it can be fetched (trains.js)
      const T = RAIL.tt, lms = state.ms + state.offset; if (!T) return { ...sec, data: [['ZÜGE', 'Fahrplan wird geladen …']] };
      if (lms > T.lastDay + 864e5) return { ...sec, data: [['ZÜGE', 'Fahrplan abgelaufen · Zeiten geschätzt']] };
      const sts = sec.live === 'barlow' ? [2] : sec.live === 'stpancras' ? [1, 2] : [0];
      const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
      const row = (e) => `${pad(Math.floor(e.m / 60) % 24)}:${pad(Math.floor(e.m) % 60)}${e.late > 0 ? ` +${Math.round(e.late)}` : ''} · ${cut(e.place, 21)}${e.plat ? ` · Gl. ${e.plat}${e.guess ? '*' : ''}` : ''}`;
      const D = T.board(lms, sts, sec.live === 'kingsx' ? 3 : 2), A = T.board(lms, sts, 1, true), N = T.count(lms, sts), any = [...D, ...A];
      const src = any.some((e) => e.live) ? 'Fahrplan und Echtzeit' : T.isEstimate(lms) ? 'Fahrplan eines ähnlichen Tages' : 'Fahrplan';
      return { ...sec, data: [...D.map((e, i) => [i ? '' : 'NÄCHSTE ABFAHRTEN', row(e)]), ...A.map((e) => ['NÄCHSTE ANKUNFT', row(e)]), ['HEUTE', `${N.dep} Abfahrten · ${src}`], ...(any.some((e) => e.guess) ? [['* GLEIS', 'geschätzt']] : [])] };
    }
    if (sec.live === 'eye') {
      const E = state.eye; if (!E) return sec;
      const st = E.closed ? 'heute geschlossen (Weihnachten)' : E.isOpen ? `dreht sich · bis ${hm(E.close)}` : E.hm < E.open ? `steht · öffnet ${hm(E.open)}` : 'steht · Feierabend';
      return { ...sec, data: [['HEUTE', `${de(Math.floor(E.turns), 0)} Runden · ≈ ${de(E.visitors, 0)} Fahrgäste*`], ['STATUS', st], ['GANZ OBEN', `Kabine ${E.top}`], ['* SCHÄTZUNG', '3,5 Mio. Fahrgäste im Jahr']] };
    }
    return sec;
  }

  // ------------------------------------------------------------------------------------------ labels and focus
  const CARD = { x: 70, y: 470, w: 600, h: 300 };
  const PANELS = () => [[50, 40, 640, 740], [W - 650, 40, 600, 700], [50, 1110, 640, 300], [W - 650, 1000, 600, 410]];
  const tagSide = new Map();
  function drawTags(cur) {
    // Only the places near the one shown get a label (far ones would shine through the buildings in front), up to eight,
    // the nearest first; a label that still overlaps another after they have been spread out is left out.
    const tags = [], open = state.explode > 0.25, curD = anchorOf(cur).distanceTo(camera.position), reach = Math.max(curD * 1.7, 350);
    for (const sec of SECTIONS) {
      if (open && !sec.explode && sec !== cur) continue;
      if (!open && sec.explode && sec !== cur && sec.id !== 'glocke') continue;
      if (sec.id === 'inschrift' && sec !== cur) continue;
      if (sec.group && sec !== cur && sec.group !== cur.group && cur.id !== 'ramsay') continue;   // the venues' labels only while the camera is up there
      if ((cur.group || cur.id === 'ramsay') && sec !== cur && sec.group !== 'bishopsgate' && sec.id !== 'ramsay') continue;   // up there: only the building's own
      if (cur.cam && cur.cam.near && sec !== cur) continue;   // inside a hall: no labels shining through its walls
      const wp = anchorOf(sec), dist = wp.distanceTo(camera.position);
      if (sec !== cur && dist > reach) continue;
      const p = project(wp); if (!p.ok || p.x < -50 || p.x > W + 50 || p.y < -50 || p.y > 1490) continue;
      // which side the label sits on: decided once, and only changed when the point has clearly crossed the middle
      // (an anchor on the tower's axis would otherwise flip from frame to frame as the camera circles)
      const prevSide = tagSide.get(sec.id), side = prevSide && Math.abs(p.x - W / 2) < 220 ? prevSide : (p.x < W / 2 ? -1 : 1);
      tagSide.set(sec.id, side);
      const focus = sec === cur, idx = pad(SECTIONS.indexOf(sec) + 1);
      font(16, 600); const w = ctx.measureText(idx + '  ' + sec.short).width + 20, lx = p.x + side * 46;
      tags.push({ sec, p, focus, side, idx, w, lx, ly: p.y - 52, bx: side < 0 ? lx - w : lx, rank: focus ? -1 : dist });
    }
    tags.sort((a, b) => a.rank - b.rank); tags.length = Math.min(tags.length, 8);
    tags.sort((a, b) => a.ly - b.ly);
    for (let it = 0; it < 6; it++) for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) {
      const a = tags[i], b = tags[j];
      if (a.bx < b.bx + b.w + 8 && b.bx < a.bx + a.w + 8 && Math.abs(a.ly - b.ly) < 34) { const push = (34 - Math.abs(a.ly - b.ly)) / 2; if (a.ly <= b.ly) { a.ly -= push; b.ly += push; } else { a.ly += push; b.ly -= push; } }
    }
    const shown = [];
    for (const t of [...tags].sort((a, b) => a.rank - b.rank)) {
      if (!t.focus && shown.some((o) => t.bx < o.bx + o.w + 4 && o.bx < t.bx + t.w + 4 && Math.abs(t.ly - o.ly) < 30)) continue;
      shown.push(t);
    }
    for (const { sec, p, focus, side, idx, w, lx, ly, bx } of shown) {
      if (PANELS().some(([x, y, pw, ph]) => bx < x + pw && bx + w > x && ly + 14 > y && ly - 14 < y + ph)) continue;
      const c = focus ? 'mauve' : 'teal', a = focus ? 1 : 0.75;
      ctx.strokeStyle = rgba(c, 0.5 * a); ctx.lineWidth = 1.3; ctx.setLineDash([4, 5]);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(lx, ly + 8); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = rgba(c, 0.95 * a); ctx.fillRect(p.x - 3.5, p.y - 3.5, 7, 7);
      ctx.fillStyle = rgba('crust', 0.72); ctx.fillRect(bx, ly - 14, w, 28);
      ctx.fillStyle = rgba(c, 0.9 * a); ctx.fillRect(side < 0 ? bx + w - 3 : bx, ly - 14, 3, 28);
      txt(idx, bx + 10, ly + 6, 'overlay2', 16, 600, 'left', a);
      font(16, 600); txt(sec.short, bx + 10 + ctx.measureText(idx + '  ').width, ly + 6, focus ? 'mauve' : 'text', 16, 600, 'left', a);
    }
  }
  // a ground outline (Westminster frame) drawn as a glowing fence: clipped at the camera's near plane, so it stays whole
  // when the camera stands inside the zone
  const vz = new THREE.Vector3();
  function drawZone(pts, fade, ft) {
    const near = -(camera.near + 1), poly = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], n = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 40));
      for (let k = 0; k < n; k++) poly.push(local(ax + (bx - ax) * k / n, 1, az + (bz - az) * k / n).applyMatrix4(camera.matrixWorldInverse));
    }
    const clip = [];   // Sutherland–Hodgman against z = near (view space looks down -z)
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], ain = a.z < near, bin = b.z < near;
      if (ain) clip.push(a);
      if (ain !== bin) clip.push(a.clone().lerp(b, (near - a.z) / (b.z - a.z)));
    }
    if (clip.length < 3) return;
    const scr = clip.map((p) => { vz.copy(p).applyMatrix4(camera.projectionMatrix); return [(vz.x * 0.5 + 0.5) * W, (-vz.y * 0.5 + 0.5) * 1440]; });
    const path = () => { ctx.beginPath(); scr.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
    const grow = ease(ft / 1.2);
    path(); ctx.fillStyle = rgba('mauve', 0.07 * fade * grow); ctx.fill();
    ctx.lineJoin = 'round';
    path(); ctx.strokeStyle = rgba('mauve', 0.22 * fade); ctx.lineWidth = 9 * grow; ctx.stroke();
    path(); ctx.strokeStyle = rgba('mauve', 0.95 * fade); ctx.lineWidth = 2.2; ctx.setLineDash([18, 10]); ctx.lineDashOffset = -ft * 40; ctx.stroke();
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
  }
  // the place's ground plan, drawn in the scene (so buildings in front hide it): a glowing band on the ground round
  // the outline and a low curtain of light along it, with dashes running round
  const zoneMat = new THREE.ShaderMaterial({
    uniforms: { op: { value: 0 }, t: { value: 0 }, col: { value: new THREE.Color(PAL.mauve) } },
    vertexShader: `attribute vec2 sv; varying vec2 vS; void main() { vS = sv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float op, t; uniform vec3 col; varying vec2 vS;
      void main() {
        float dash = step(0.45, fract(vS.x / 9.0 - t * 0.5));
        float a = vS.y < 0.0 ? (1.0 - smoothstep(0.0, 1.0, -vS.y)) * 0.55 + (1.0 - smoothstep(0.0, 0.12, -vS.y)) * 0.6 * dash
                             : (1.0 - vS.y) * (1.0 - vS.y) * 0.5;
        gl_FragColor = vec4(col * 1.4, a * op);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  const zones = new Map();
  function zoneMesh(pts) {
    if (zones.has(pts)) return zones.get(pts);
    let area = 0; for (let i = 0; i < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length]; area += ax * bz - bx * az; }
    const sg = area > 0 ? -1 : 1, pos = [], sv = [], W0 = 3.5, H0 = 2.6, Y = 0.3;
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.01) continue;
      const nx = sg * (bz - az) / L, nz = -sg * (bx - ax) / L, s1 = s + L;
      const q = (p) => pos.push(...p);
      // the ground band, outward (sv.y from 0 at the wall to -1 at its outer edge)
      q([ax, Y, az]); q([bx, Y, bz]); q([bx + nx * W0, Y, bz + nz * W0]); q([ax, Y, az]); q([bx + nx * W0, Y, bz + nz * W0]); q([ax + nx * W0, Y, az + nz * W0]);
      sv.push(s, 0, s1, 0, s1, -1, s, 0, s1, -1, s, -1);
      // the curtain, 0.4 m out from the wall
      const ox = nx * 0.4, oz = nz * 0.4;
      q([ax + ox, Y, az + oz]); q([bx + ox, Y, bz + oz]); q([bx + ox, Y + H0, bz + oz]); q([ax + ox, Y, az + oz]); q([bx + ox, Y + H0, bz + oz]); q([ax + ox, Y + H0, az + oz]);
      sv.push(s, 0.001, s1, 0.001, s1, 1, s, 0.001, s1, 1, s, 1);
      s = s1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('sv', new THREE.Float32BufferAttribute(sv, 2));
    const m = new THREE.Mesh(g, zoneMat); m.renderOrder = 5; m.frustumCulled = false; m.visible = false; WEST.add(m);
    zones.set(pts, m); return m;
  }
  let zoneOn = null;
  function drawZone3(pts, fade, ft) {
    const m = zoneMesh(pts);
    m.visible = true; zoneOn = m;
    zoneMat.uniforms.op.value = fade * ease(ft / 1.2); zoneMat.uniforms.t.value = ft;
  }
  // a band of storeys drawn as a glowing prism round a building's outline (Westminster frame): bottom and top rings and
  // the corners between them; a segment with an end behind the camera is left out
  function drawPrism(pr, fade, ft, weak = false) {
    const col = pr.col || 'mauve';
    // only the faces towards the camera get the bright line; the edges behind the building stay faint
    const grow = ease(ft / 0.9), yc = (pr.y0 + pr.y1) / 2, y0 = yc + (pr.y0 - yc) * grow, y1 = yc + (pr.y1 - yc) * grow;
    const P = pr.pts, n = P.length, cam = WEST.worldToLocal(camera.position.clone());
    const cx = P.reduce((a, p) => a + p[0], 0) / n, cz = P.reduce((a, p) => a + p[1], 0) / n;
    const front = P.map(([ax, az], i) => {
      const [bx, bz] = P[(i + 1) % n], mx = (ax + bx) / 2, mz = (az + bz) / 2;
      let nx = bz - az, nz = -(bx - ax); if (nx * (mx - cx) + nz * (mz - cz) < 0) { nx = -nx; nz = -nz; }
      return nx * (cam.x - mx) + nz * (cam.z - mz) > 0;
    });
    const above = cam.y > y1, below = cam.y < y0;
    const lo = P.map(([x, z]) => project(local(x, y0, z))), hi = P.map(([x, z]) => project(local(x, y1, z)));
    const lines = (vis) => {
      ctx.beginPath();
      const seg = (a, b) => { if (a.ok && b.ok) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); } };
      for (let i = 0; i < n; i++) {
        const f = front[i], fPrev = front[(i + n - 1) % n];
        if ((f || below) === vis) seg(lo[i], lo[(i + 1) % n]);
        if ((f || above) === vis) seg(hi[i], hi[(i + 1) % n]);
        if ((f || fPrev) === vis) seg(lo[i], hi[i]);
      }
    };
    ctx.lineJoin = 'round';
    if (weak) { lines(true); ctx.strokeStyle = rgba(col, 0.55 * fade); ctx.lineWidth = 1.2; ctx.setLineDash([]); ctx.stroke(); }
    else {
      lines(false); ctx.strokeStyle = rgba(col, 0.22 * fade); ctx.lineWidth = 1.2; ctx.setLineDash([4, 6]); ctx.stroke();
      lines(true); ctx.strokeStyle = rgba(col, 0.25 * fade); ctx.lineWidth = 8; ctx.setLineDash([]); ctx.stroke();
      ctx.strokeStyle = rgba(col, 0.95 * fade); ctx.lineWidth = 2; ctx.setLineDash([14, 8]); ctx.lineDashOffset = -ft * 30; ctx.stroke();
      ctx.setLineDash([]); ctx.lineDashOffset = 0;
    }
    // a fill on each face towards the camera, like the building's own graphic of its floors (edge: the outline alone)
    if (pr.edge) return;
    ctx.fillStyle = rgba(col, (weak ? 0.3 : 0.42) * fade * grow);
    for (let i = 0; i < n; i++) if (front[i]) {
      const a = lo[i], b = lo[(i + 1) % n], c = hi[(i + 1) % n], d = hi[i];
      if (a.ok && b.ok && c.ok && d.ok) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill(); }
    }
  }
  function drawFocus(sec, ft) {
    const fade = ease(ft / 0.6) * (1 - ease((ft - (state.dur - 0.6)) / 0.6));
    const ap = project(anchorOf(sec));
    if (zoneOn && zoneOn !== zones.get(sec.zone3)) zoneOn.visible = false;
    if (sec.zone3) drawZone3(sec.zone3, fade, ft);
    else if (sec.zone) drawZone(sec.zone, fade, ft);
    else if (sec.prism) {
      // 22 Bishopsgate: every venue of the crown in its colour, the one shown outlined
      if (sec.group || sec.id === 'ramsay') for (const o of SECTIONS) if (o.group === 'bishopsgate' && o !== sec && o.prism && o.id !== 'h22') drawPrism(o.prism, fade, ft, true);
      drawPrism(sec.prism, fade, ft);
    }
    else {
      let b = sec.layers && !['ziffer'].includes(sec.layers[0]) ? screenBox(sec.layers) : null;
      if (!b || b[2] - b[0] > W * 0.7) b = [ap.x - 70, ap.y - 50, ap.x + 70, ap.y + 50];
      const m = 16 + 40 * (1 - ease(ft / 0.7));
      brackets(b[0] - m, b[1] - m, b[2] + m, b[3] + m, 'mauve', 0.95 * fade, 46);
    }
    const cx = CARD.x + CARD.w, cy = CARD.y + 60, ex = cx + 60, draw = ease((ft - 0.3) / 0.8);
    const len0 = Math.hypot(ex - ap.x, cy - ap.y), len1 = ex - cx; let left = draw * (len0 + len1);
    ctx.strokeStyle = rgba('mauve', 0.8 * fade); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(ap.x, ap.y);
    const f0 = Math.min(1, left / len0); ctx.lineTo(ap.x + (ex - ap.x) * f0, ap.y + (cy - ap.y) * f0); left -= len0;
    if (left > 0) ctx.lineTo(ex - (ex - cx) * Math.min(1, left / len1), cy);
    ctx.stroke();
    const pr = 8 + 18 * ((ft * 0.8) % 1);
    ctx.strokeStyle = rgba('mauve', fade * (1 - (ft * 0.8) % 1)); ctx.beginPath(); ctx.arc(ap.x, ap.y, pr, 0, 7); ctx.stroke();
    ctx.fillStyle = rgba('mauve', fade); ctx.beginPath(); ctx.arc(ap.x, ap.y, 5, 0, 7); ctx.fill();
  }
  function drawCard(sec0, ft, i) {
    const sec = liveSection(sec0), a = ease(ft / 0.4) * (1 - ease((ft - (state.dur - 0.5)) / 0.5)), { x, y, w } = CARD;
    const h = Math.max(CARD.h, 132 + wrap(sec.text, 18, w - 44).length * 26 + 22 + sec.data.length * 28);
    panel(x, y, w, h, `ABSCHNITT ${pad(i + 1)} / ${SECTIONS.length}${sec.explode ? '  ·  EXPLOSIONSANSICHT' : ''}`, a);
    const typed = Math.floor(clamp(ft - 0.9, 0, 99) * 60);
    txt(sec.name.slice(0, Math.floor(clamp(ft - 0.5, 0, 99) * 30)), x + 22, y + 94, 'mauve', 32, 700, 'left', a);
    const lines = wrap(sec.text, 18, w - 44); let used = 0;
    lines.forEach((ln, k) => {
      const show = ln.slice(0, clamp(typed - used, 0, ln.length)); used += ln.length;
      txt(show, x + 22, y + 132 + k * 26, 'subtext1', 18, 400, 'left', a);
      if (show.length < ln.length && show.length > 0 && Math.floor(ft * 4) % 2) { font(18); ctx.fillStyle = rgba('teal', a); ctx.fillRect(x + 24 + ctx.measureText(show).width, y + 117 + k * 26, 10, 19); }
    });
    const dy = y + 132 + lines.length * 26 + 22, da = a * ease((typed - used) / 30);
    sec.data.forEach(([k, vv], j) => { txt(k, x + 22, dy + j * 28, 'overlay2', 15, 600, 'left', da); txt(vv, x + w - 22, dy + j * 28, 'teal', 17, 600, 'right', da); ctx.fillStyle = rgba('overlay0', 0.35 * da); ctx.fillRect(x + 22, dy + j * 28 + 8, w - 44, 1); });
  }

  // ------------------------------------------------------------------------------------------ panels
  // the top panel: Big Ben's own facts, or the place the camera is at, with a live strip of its own
  const KX = 111320 * Math.cos(LAT * Math.PI / 180), KZ = 110950, TH = 7 * Math.PI / 180;
  function dms(v, pos, neg) { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60); return `${d}°${pad(m)}′${pad(Math.min(59, s))}″${v >= 0 ? pos : neg}`; }
  function coordOf([x, z]) {   // Westminster frame → latitude and longitude
    const ex = x * Math.cos(TH) - z * Math.sin(TH), sz = x * Math.sin(TH) + z * Math.cos(TH);
    return `${dms(LAT - sz / KZ, 'N', 'S')}  ${dms(LON + ex / KX, 'E', 'W')}`;
  }
  let factsKey = null, factsT = 0, rsCache = null;
  function bar(px, py, pw, spans, mark, color) {
    ctx.fillStyle = rgba('surface1', 0.8); ctx.fillRect(px, py + 16, pw, 6);
    for (const [a, b, c, al] of spans) { ctx.fillStyle = rgba(c, al); ctx.fillRect(px + pw * clamp(a, 0, 1), py + 16, pw * (clamp(b, 0, 1) - clamp(a, 0, 1)), 6); }
    if (mark !== null) { ctx.fillStyle = rgba(color, 0.95); ctx.fillRect(px + pw * clamp(mark, 0, 1) - 4, py + 12, 8, 14); }
  }
  function drawFacts() {
    const x = 70, y = 52, w = 600, h = 392, sec = state.section, F = sec.facts, key = F ? sec.id : 'bigben';
    if (key !== factsKey) { factsKey = key; factsT = state.t; }
    const a = ease((state.t - factsT) / 0.7);
    panel(x, y, w, h, null);
    const px = x + 22, py = y + 300, pw = w - 44, ms = state.ms;
    if (!F) {
      txt('BIG BEN', x + 22, y + 54, 'text', 42, 700, 'left', a);
      txt('ELIZABETH TOWER // 3D-EXPLOSIONSANSICHT', x + 22, y + 84, 'lavender', 16, 600, 'left', 0.85 * a);
      txt('51°30′02″N  0°07′28″W  · WESTMINSTER, LONDON', x + 22, y + 110, 'overlay2', 15, 400, 'left', a);
      const rows = [['BAUZEIT', '1843 – 1859'], ['ARCHITEKTEN', 'Charles Barry · A. W. N. Pugin'], ['HÖHE', '96 m · 334 Stufen'],
        ['GROSSE GLOCKE', '13,7 t · Ton E'], ['UHR IN GANG', 'seit 31. Mai 1859']];
      rows.forEach(([k, vv], i) => { const yy = y + 148 + i * 26; txt(k, x + 22, yy, 'overlay2', 15, 600, 'left', a); txt(vv, x + w - 22, yy, 'text', 17, 400, 'right', a); });
      // the pendulum, live: a small swinging bar and its beat counter
      const ph = Math.sin((ms % 4000) / 4000 * Math.PI * 2);
      txt('PENDEL LIVE', px, py, 'overlay2', 15, 600); txt(`Schlag ${Math.floor(ms / 2000) % 10000}`, px + pw, py, 'subtext0', 15, 400, 'right');
      ctx.fillStyle = rgba('surface1', 0.8); ctx.fillRect(px, py + 16, pw, 6);
      ctx.fillStyle = rgba('peach', 0.95); ctx.fillRect(px + pw / 2 + ph * pw * 0.45 - 4, py + 12, 8, 14);
      ctx.fillStyle = rgba('peach', 0.25); ctx.fillRect(px + pw / 2 - 1, py + 10, 2, 18);
      const tick = (ms % 2000) < 140; txt(tick ? 'TICK' : '', px, py + 52, 'peach', 14, 700);
      txt('4,4 m · 310 kg · 2 s pro Schlag', px + pw, py + 52, 'overlay0', 13, 400, 'right');
      return;
    }
    font(42, 700); const big = ctx.measureText(F.title).width > w - 44 ? 34 : 42;
    txt(F.title, x + 22, y + 54, 'text', big, 700, 'left', a);
    txt(F.sub, x + 22, y + 84, 'lavender', 16, 600, 'left', 0.85 * a);
    txt(`${coordOf(F.at)}  · ${F.where}`, x + 22, y + 110, 'overlay2', 15, 400, 'left', a);
    F.rows.forEach(([k, vv], i) => { const yy = y + 148 + i * 26; txt(k, x + 22, yy, 'overlay2', 15, 600, 'left', a); txt(vv, x + w - 22, yy, 'text', 17, 400, 'right', a); });
    const lt = new Date(ms + state.offset), hNow = (lt.getUTCHours() + lt.getUTCMinutes() / 60) / 24;
    const hm = (t) => { const d = new Date(t + state.offset); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
    const hOf = (t) => { const d = new Date(t + state.offset); return (d.getUTCHours() + d.getUTCMinutes() / 60) / 24; };
    if (F.strip === 'day') {
      const day0 = Math.floor(ms / 864e5); if (!rsCache || rsCache.d !== day0) rsCache = { d: day0, v: riseSet(ms) };
      const rs = rsCache.v, r = rs.rise ? hOf(rs.rise.t) : 0.33, s = rs.set ? hOf(rs.set.t) : 0.67;
      txt('TAG IN LONDON', px, py, 'overlay2', 15, 600, 'left', a);
      txt(rs.rise && rs.set ? `Sonne ↑ ${hm(rs.rise.t)} · ↓ ${hm(rs.set.t)}` : '', px + pw, py, 'subtext0', 15, 400, 'right', a);
      bar(px, py, pw, [[r, s, 'yellow', 0.45]], hNow, 'peach');
      txt('0', px, py + 52, 'overlay0', 13, 400, 'left', a); txt('12', px + pw / 2, py + 52, 'overlay0', 13, 400, 'center', a); txt('24 Uhr', px + pw, py + 52, 'overlay0', 13, 400, 'right', a);
    } else if (F.strip === 'tide') {
      const td = state.tide, lo = -3, hi = 4.5;
      txt('PEGEL LIVE', px, py, 'overlay2', 15, 600, 'left', a);
      txt(td ? `${td.level >= 0 ? '+' : '−'}${Math.abs(td.level).toFixed(2).replace('.', ',')} m NN · ${td.rising ? 'steigend ▲' : 'fallend ▼'}` : 'lädt …', px + pw, py, 'subtext0', 15, 400, 'right', a);
      bar(px, py, pw, [[0, (0 - lo) / (hi - lo), 'blue', 0.35]], td ? (td.level - lo) / (hi - lo) : null, 'teal');
      txt('Niedrigwasser', px, py + 52, 'overlay0', 13, 400, 'left', a); txt('Tidenhub bis 7 m', px + pw / 2, py + 52, 'overlay0', 13, 400, 'center', a); txt('Hochwasser', px + pw, py + 52, 'overlay0', 13, 400, 'right', a);
    } else if (F.strip === 'eye') {
      const e = state.eye, f = e ? e.turns % 1 : 0;
      txt('RUNDE LIVE', px, py, 'overlay2', 15, 600, 'left', a);
      txt(!e ? '' : e.isOpen ? `Runde ${Math.floor(e.turns) + 1} · ${Math.round(f * 100)} %` : e.closed ? 'heute geschlossen' : `steht · ${pad(e.open)}:00 – 20:30`, px + pw, py, 'subtext0', 15, 400, 'right', a);
      bar(px, py, pw, [[0, e && e.isOpen ? f : 0, 'mauve', 0.6]], e && e.isOpen ? f : null, 'mauve');
      txt('Einstieg', px, py + 52, 'overlay0', 13, 400, 'left', a); txt('135 m', px + pw / 2, py + 52, 'overlay0', 13, 400, 'center', a); txt('Ausstieg', px + pw, py + 52, 'overlay0', 13, 400, 'right', a);
    } else if (F.strip === 'hours') {
      // opening hours by weekday (Sunday first), closing past midnight as 24 + h; the bar shows today and the
      // small hours left over from yesterday
      const H = F.hours, wd = lt.getUTCDay(), md = `${pad(lt.getUTCMonth() + 1)}-${pad(lt.getUTCDate())}`, shut = (H.closed || []).includes(md);
      const LV = H.live && WEB[H.live], today = shut ? null : LV && LV.closed ? null : LV && LV.hours ? LV.hours : H.days[wd], yest = H.days[(wd + 6) % 7], hh = hNow * 24, spans = [];
      if (yest && yest[1] > 24) spans.push([0, (yest[1] - 24) / 24, 'peach', 0.6]);
      if (today) spans.push([today[0] / 24, Math.min(24, today[1]) / 24, 'peach', 0.6]);
      const open = spans.some(([a0, b0]) => hNow >= a0 && hNow < b0);
      const fmt = (v) => { const w = v >= 24 ? v - 24 : v; return `${Math.floor(w)}`.padStart(2, '0') + ':' + pad(Math.round((w % 1) * 60)); };
      const status = open ? `jetzt geöffnet · bis ${fmt(today && hh >= today[0] ? today[1] : yest[1])}` : shut ? 'heute geschlossen' : !today ? 'heute Ruhetag' : hh < today[0] ? `öffnet heute ${fmt(today[0])}` : 'heute geschlossen';
      txt(H.label, px, py, 'overlay2', 15, 600, 'left', a);
      txt(status, px + pw, py, open ? 'green' : 'subtext0', 15, 400, 'right', a);
      bar(px, py, pw, spans, hNow, 'peach');
      txt('0', px, py + 52, 'overlay0', 13, 400, 'left', a); txt('12', px + pw / 2, py + 52, 'overlay0', 13, 400, 'center', a); txt(`Quelle: ${H.src}`, px + pw, py + 52, 'overlay0', 13, 400, 'right', a);
    }
  }

  function drawLive(t) {
    const w = 560, x = W - 70 - w, y = 52, h = 660, ms = state.ms, d = new Date(ms), s = state.sun, M = state.moon;
    panel(x, y, w, h, 'LIVE // WESTMINSTER');
    const lt = new Date(ms + state.offset), hh = pad(lt.getUTCHours()), mm = pad(lt.getUTCMinutes()), ss = pad(lt.getUTCSeconds());
    txt(`${hh}:${mm}`, x + 22, y + 118, 'text', 62, 700); font(62, 700); const cw = ctx.measureText(`${hh}:${mm}`).width;
    txt(`:${ss}`, x + 26 + cw, y + 118, 'lavender', 28, 600);
    txt(LON_DAY.format(d).replace(',', ''), x + w - 22, y + 80, 'subtext0', 17, 400, 'right');
    txt(`Ortszeit ${state.offset ? 'BST' : 'GMT'} · bei dir ${LOC_HM.format(d)}`, x + w - 22, y + 112, 'overlay1', 14, 400, 'right');
    rule(x + 22, y + 140, w - 44);
    // the next stroke
    const nx = state.nextEv, le = state.lastEv, ringing = state.chime && (state.chime.chime || state.chime.strike);
    txt('NÄCHSTER GLOCKENSCHLAG', x + 22, y + 172, 'peach', 16, 700);
    if (nx) {
      const isHour = nx.bell === 0 || (nx.change !== undefined && nextHourQuarters(nx));
      txt(ringing ? (le && le.bell === 0 ? `BIG BEN · SCHLAG ${le.strike} VON ${le.of}` : 'VIERTELSTUNDEN-GLOCKEN') : countdown((nx.t - ms) / 1000), x + 22, y + 214, ringing ? 'yellow' : 'text', ringing ? 26 : 34, 700);
      const lab = nx.bell === 0 ? `Stundenschlag ${nx.of} Uhr` : quarterLabel(nx);
      txt(lab, x + 22, y + 242, 'subtext0', 15);
    }
    rule(x + 22, y + 262, w - 44);
    // the Ayrton Light
    const [ls, lc] = lightText();
    txt('AYRTON-LICHT', x + 22, y + 292, 'overlay2', 15, 600);
    ctx.fillStyle = rgba(state.lit ? 'yellow' : 'surface2', state.lit ? 0.6 + 0.4 * Math.sin(t * 2) ** 2 : 1); ctx.beginPath(); ctx.arc(x + w - 36, y + 287, 9, 0, 7); ctx.fill();
    txt(ls, x + 22, y + 318, lc, 17, 700);
    rule(x + 22, y + 338, w - 44);
    // sun and moon
    txt('SONNE', x + 22, y + 368, 'overlay2', 15, 600);
    txt(`${de(s.alt, 1)}°  ·  AZ ${de(s.az, 0)}°`, x + 22, y + 394, s.alt > 0 ? 'yellow' : 'overlay1', 19, 700);
    txt('MOND', x + 300, y + 368, 'overlay2', 15, 600);
    txt(`${de(M.lit * 100, 0)} % · ${M.alt > 0 ? 'über' : 'unter'} Horizont`, x + 300, y + 394, 'lavender', 16, 600);
    rule(x + 22, y + 414, w - 44);
    // weather
    txt('WETTER', x + 22, y + 444, 'overlay2', 15, 600);
    const wd = WX.data;
    if (wd) {
      const a = Date.now() - wd.at > 2 * 36e5 ? 0.5 : 1;
      txt(deg(wd.temp), x + 22, y + 492, 'text', 42, 700, 'left', a); font(42, 700); const tw = ctx.measureText(deg(wd.temp)).width;
      txt('C', x + 26 + tw, y + 492, 'overlay2', 20, 600, 'left', a);
      txt(wd.desc.length > 26 ? wd.desc.slice(0, 25) + '…' : wd.desc, x + 150, y + 472, 'subtext1', 17, 400, 'left', a);
      txt(`gefühlt ${deg(wd.feels)} · ${Math.round(wd.hum)} % · Wolken ${Math.round(wd.cloud ?? 0)} %`, x + 150, y + 496, 'subtext0', 14, 400, 'left', a);
      const at = new Date(wd.at);
      txt(`Wind ${Math.round(wd.wind)} km/h ${DIR8[Math.round(wd.dir / 45) % 8]} · Sicht ${de(wd.vis ?? 10, 0)} km · ${pad(at.getHours())}:${pad(at.getMinutes())} ${wd.src}`, x + 22, y + 526, 'overlay0', 13, 400, 'left', a);
    } else txt(WX.busy ? 'wird geladen …' : 'keine Verbindung', x + 22, y + 482, 'overlay1', 16);
    rule(x + 22, y + 548, w - 44);
    txt('LONDON EYE', x + 22, y + 580, 'overlay2', 15, 600);
    const E = state.eye, frac = E ? E.turns % 1 : 0;
    const eyeTxt = !E ? '' : E.isOpen ? `Runde ${Math.floor(E.turns) + 1} heute · ${de(frac * 100, 0)} %` : E.closed ? 'heute geschlossen' : `steht · ${de(Math.floor(E.turns), 0)} Runden heute`;
    txt(eyeTxt, x + w - 22, y + 580, 'subtext0', 15, 400, 'right');
    ctx.fillStyle = rgba('surface1', 0.8); ctx.fillRect(x + 22, y + 598, w - 44, 6);
    ctx.fillStyle = rgba('mauve', 0.9); ctx.fillRect(x + 22, y + 598, (w - 44) * (E && E.isOpen ? frac : 0), 6);
    txt(`TAKT ${pad(state.index + 1)}/${SECTIONS.length} · ${de(state.dur - state.ft, 0)} s`, x + 22, y + 636, 'overlay0', 13);
  }
  // quarter chimes before the hour belong to the hour
  function nextHourQuarters(ev) { return false; }
  function quarterLabel(ev) {
    const lt = new Date(ev.t + state.offset), m = lt.getUTCMinutes();
    return m >= 59 ? 'Westminster Quarters, dann Stundenschlag' : m >= 45 ? 'Dreiviertel: Wechsel 4 · 5 · 1' : m >= 30 ? 'Halb: Wechsel 2 · 3' : 'Viertel: Wechsel 1';
  }

  const CHRON = [[1834, 'alter Palast brennt'], [1843, 'Grundstein, 28. Sept.'], [1859, 'Uhr läuft · Glocke reißt'], [1863, 'Big Ben schlägt wieder'],
    [1873, 'Ayrton-Licht'], [2012, 'Name Elizabeth Tower'], [2017, 'Restaurierung bis 2022']];
  function drawChronicle(t) {
    const x = 70, y = 1130, w = 600, h = 258;
    panel(x, y, w, h, 'CHRONIK');
    const cyc = (t % 24) / 24;
    CHRON.forEach(([yr, label], i) => {
      const on = i / 8 <= cyc, yy = y + 82 + i * 25;
      ctx.fillStyle = rgba(on ? 'peach' : 'surface2', 1); ctx.beginPath(); ctx.arc(x + 30, yy - 5, on ? 5 : 4, 0, 7); ctx.fill();
      if (i < CHRON.length - 1) { ctx.fillStyle = rgba('overlay0', 0.5); ctx.fillRect(x + 29, yy + 1, 2, 18); }
      txt(String(yr), x + 48, yy, on ? 'peach' : 'overlay1', 15, 600);
      txt(label, x + 110, yy, on ? 'subtext1' : 'overlay0', 15);
    });
  }

  // the corner panel: the Thames's tide at Westminster, and while Big Ben chimes (from shortly before the first note until
  // the last stroke has died away) the Westminster Quarters, cross-faded
  let qk = 0, qT = null;
  function drawCorner(t) {
    const ms = state.ms, evs = chimeEvents(ms), near = evs.some((ev) => ev.t > ms - 5000 && ev.t < ms + 6000);
    const dt = qT === null ? 1 : Math.min(1, Math.max(0, t - qT)); qT = t;
    qk = Math.max(0, Math.min(1, qk + (near ? 1 : -1) * dt / 0.8));
    const a = ease(qk);
    if (a < 1) drawTide(1 - a);
    if (a > 0) drawQuarters(a);
  }
  const hmAt = (ms) => { const d = new Date(ms + state.offset); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  const metres = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2).replace('.', ',')} m`;
  function drawTide(a) {
    const w = 560, h = 380, x = W - 70 - w, y = 1440 - 52 - h, ms = state.ms, T = state.tide;
    panel(x, y, w, h, 'THEMSE · PEGEL WESTMINSTER', a);
    if (!T) { txt('Pegel wird geladen …', x + 22, y + 90, 'overlay1', 16, 400, 'left', a); return; }
    // the level now, big, and the next turn of the tide
    txt(metres(T.level), x + 22, y + 104, 'teal', 44, 700, 'left', a);
    txt(`über Ordnance Datum · ${T.rising ? 'Flut, steigend ▲' : 'Ebbe, fallend ▼'}`, x + 24, y + 130, 'subtext0', 14, 400, 'left', a);
    if (T.next) {
      const m = Math.max(0, Math.round((T.next.t - ms) / 6e4));
      txt(T.next.high ? 'HOCHWASSER' : 'NIEDRIGWASSER', x + w - 22, y + 78, 'overlay1', 12, 600, 'right', a);
      txt(`${hmAt(T.next.t)} · ${metres(T.next.v)}`, x + w - 22, y + 104, 'text', 20, 700, 'right', a);
      txt(`in ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`, x + w - 22, y + 130, 'subtext0', 14, 400, 'right', a);
    }
    // the curve: the last 12 hours as measured (dots), the fitted tide from 12 h back to 12 h ahead (line), now marked
    const cx = x + 48, cw = w - 76, cy = y + 160, ch = 150, lo = -4, hi = 5, t0 = ms - 12 * 36e5, span = 24 * 36e5;
    const X = (tt) => cx + (tt - t0) / span * cw, Y = (v) => cy + ch - (v - lo) / (hi - lo) * ch;
    for (const v of [-2, 0, 2, 4]) {
      ctx.fillStyle = rgba('overlay0', (v === 0 ? 0.45 : 0.2) * a); ctx.fillRect(cx, Y(v), cw, 1);
      txt(`${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`, cx - 8, Y(v) + 4, 'overlay0', 11, 600, 'right', a);
    }
    for (let k = -12; k <= 12; k += 6) { const tt = ms + k * 36e5; ctx.fillStyle = rgba('overlay0', 0.25 * a); ctx.fillRect(X(tt), cy, 1, ch); txt(k ? hmAt(tt) : 'JETZT', X(tt), cy + ch + 18, k ? 'overlay0' : 'teal', 11, 600, 'center', a); }
    ctx.beginPath(); for (let i = 0; i <= 96; i++) { const tt = t0 + span * i / 96, px = X(tt), py = Y(T.curve(tt)); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.strokeStyle = rgba('blue', 0.85 * a); ctx.lineWidth = 2; ctx.setLineDash([]); ctx.stroke();
    ctx.lineTo(X(t0 + span), cy + ch); ctx.lineTo(X(t0), cy + ch); ctx.closePath(); ctx.fillStyle = rgba('blue', 0.12 * a); ctx.fill();
    ctx.fillStyle = rgba('lavender', 0.8 * a);
    for (const [tt, v] of T.pts || []) if (tt >= t0 && tt <= ms) { ctx.beginPath(); ctx.arc(X(tt), Y(v), 1.8, 0, 7); ctx.fill(); }
    ctx.fillStyle = rgba('teal', a); ctx.beginPath(); ctx.arc(X(ms), Y(T.level), 5, 0, 7); ctx.fill();
    ctx.strokeStyle = rgba('teal', 0.4 * a); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(ms), Y(T.level), 9 + (ms % 2000) / 200, 0, 7); ctx.stroke();
    // the next chime, as a hint that the panel will turn into the Quarters then
    const nx = state.nextEv; if (nx) { const s = Math.max(0, Math.round((nx.t - ms) / 1000)); txt(`Punkte: gemessen (Environment Agency) · nächster Glockenschlag in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, x + 22, y + h - 18, 'overlay0', 12, 600, 'left', a); }
  }

  // the Westminster Quarters: five changes on a little staff; the notes light up as they are struck
  function drawQuarters(a = 1) {
    const w = 560, h = 380, x = W - 70 - w, y = 1440 - 52 - h, ms = state.ms;
    ctx.save(); ctx.globalAlpha = a;
    panel(x, y, w, h, 'WESTMINSTER QUARTERS');
    const evs = chimeEvents(ms), lt = new Date(ms + state.offset);
    let cur = null; for (const ev of evs) { if (ev.t <= ms && ms - ev.t < 1600) cur = ev; }
    const rowH = 50, sx = x + 130, sw = w - 160;
    for (let c = 0; c < 5; c++) {
      const yy = y + 92 + c * rowH;
      txt(`${c + 1}`, x + 26, yy + 6, cur && cur.change === c ? 'peach' : 'overlay1', 18, 700);
      for (let l = 0; l < 5; l++) { ctx.fillStyle = rgba('overlay0', 0.35); ctx.fillRect(sx - 10, yy - 16 + l * 6, sw + 10, 1); }
      CH[c].forEach((bell, k) => {
        const nx = sx + 20 + k * (sw / 4), ny = yy + 8 - PITCH[bell] * 6, on = cur && cur.change === c && cur.note === k;
        ctx.fillStyle = rgba(on ? 'peach' : 'lavender', on ? 1 : 0.7); ctx.beginPath(); ctx.ellipse(nx, ny, k === 3 ? 9 : 7.5, 6, -0.35, 0, 7);
        if (k === 3) { ctx.lineWidth = 2.2; ctx.strokeStyle = ctx.fillStyle; ctx.stroke(); } else ctx.fill();
        ctx.fillRect(nx + 6, ny - 26, 2, 26);
        txt(NOTE[bell], nx + 16, ny + 5, on ? 'peach' : 'overlay1', 11, 600);
        if (on) { ctx.strokeStyle = rgba('peach', 1 - (ms - cur.t) / 1600); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(nx, ny, 12 + (ms - cur.t) / 60, 0, 7); ctx.stroke(); }
      });
    }
    const le = state.lastEv, ringing = state.chime && state.chime.strike && le && le.bell === 0;
    txt(ringing ? `BIG BEN: ${'●'.repeat(le.strike)}${'○'.repeat(le.of - le.strike)}` : '¼ = 1 · ½ = 2 3 · ¾ = 4 5 1 · voll = 2 3 4 5', x + 26, y + h - 22, ringing ? 'peach' : 'overlay0', ringing ? 16 : 13, 600);
    ctx.restore();
  }

  function drawBanner(t) {
    if (state.hourMoment < 0.2) return;
    const a = ease((state.hourMoment - 0.2) / 0.5), cx = W / 2, y = 150, le = state.lastEv, nx = state.nextEv;
    const lt = new Date(state.ms + state.offset), hr = ((lt.getUTCHours() + 11) % 12) + 1 + (lt.getUTCMinutes() >= 59 ? 1 : 0);
    const hour = ((hr - 1) % 12) + 1;
    const s1 = le && le.bell === 0 && state.ms - le.t < 6000 ? `BIG BEN SCHLÄGT ${le.of} UHR` : `GLEICH SCHLÄGT BIG BEN ${hour} UHR`;
    font(30, 700); const w = Math.max(ctx.measureText(s1).width, 420) + 80;
    ctx.fillStyle = rgba('crust', 0.6 * a); ctx.fillRect(cx - w / 2, y - 46, w, 92);
    brackets(cx - w / 2, y - 46, cx + w / 2, y + 46, 'peach', 0.9 * a, 18);
    txt(s1, cx, y, 'peach', 30, 700, 'center', a);
    txt(le && le.bell === 0 ? `Schlag ${le.strike} von ${le.of} · der erste Schlag markiert die volle Stunde` : 'Die Westminster-Melodie läuft · erster Schlag auf die Sekunde', cx, y + 30, 'subtext1', 16, 400, 'center', a);
  }
  function drawFrame(t) {
    brackets(24, 22, W - 24, 1418, 'lavender', 0.3, 60);
    txt('● LIVE-UHR', 720, 52, Math.floor(t) % 2 ? 'teal' : 'overlay0', 14, 600);
    txt('MODELL: ELIZABETH TOWER · ZEIGER, PENDEL, GLOCKEN, LONDON EYE UND TIDE IN ECHTZEIT', 850, 52, 'overlay1', 14, 600);
    txt('KARTE © OPENSTREETMAP-MITWIRKENDE · PEGEL: ENVIRONMENT AGENCY', W / 2, 1412, 'overlay0', 12, 600, 'center', 0.8);
  }

  return function hud(t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    if (!state.sun) return;
    ctx.setTransform(S, 0, 0, S, 0, 0);
    const sec = state.section;
    if (state.hourMoment < 0.5) drawFocus(sec, state.ft);
    drawTags(sec);
    drawFacts(); drawLive(t); drawChronicle(t); drawCorner(t);
    if (state.hourMoment < 0.5) drawCard(sec, state.ft, state.index);
    drawBanner(t); drawFrame(t);
  };
}
