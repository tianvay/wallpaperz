// hud.js: the cyber HUD over the 3D scene (a 2D canvas on top), on a 2560 x 1440 design grid scaled to the
// screen's height. Panels keep to the edges, labels follow their parts through the 3D projection.
import * as THREE from 'three';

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
    const A = state.ayrton;
    if (!A.day) return [A.src === 'keine Verbindung' ? 'KALENDER NICHT ERREICHBAR' : 'KALENDER WIRD GELADEN', 'overlay1'];
    if (state.lit) return ['LEUCHTET · PARLAMENT TAGT', 'yellow'];
    if (!A.sitting) return ['AUS · HEUTE KEINE SITZUNG', 'overlay1'];
    if (state.sittingNow) return ['AUS · SITZUNG BEI TAGESLICHT', 'subtext0'];
    return [`AUS · SITZUNG ≈ ${hm(A.start)}–${hm(A.end)}`, 'subtext0'];
  };
  const LON_HM2 = (ms) => LON_HM.format(new Date(ms));
  function liveSection(sec) {
    if (sec.live === 'ayrton') {
      const [s] = lightText(), A = state.ayrton;
      return { ...sec, data: [['STATUS', s], ['QUELLE', A.sitting ? `${A.src} · Ende geschätzt` : A.src || '–']] };
    }
    if (sec.live === 'parlament') {
      const A = state.ayrton;
      const s = !A.day ? 'Kalender wird geladen' : !A.sitting ? 'heute keine Sitzung' : state.sittingNow ? `tagt jetzt · bis ≈ ${hm(A.end)}` : `Sitzung ≈ ${hm(A.start)}–${hm(A.end)}`;
      return { ...sec, data: [['UNTERHAUS', s], ['GRUNDFLÄCHE', '112.476 m² · 1.100 Räume']] };
    }
    if (sec.live === 'bridge') {
      const T = state.tide;
      const lv = T && T.level !== null ? `${T.level < 0 ? '−' : '+'}${de(Math.abs(T.level), 2)} m NN · ${T.rising ? 'steigend ▲' : 'fallend ▼'}` : 'wird geladen …';
      const nx = T && T.next ? `${T.next.high ? 'Hochwasser' : 'Niedrigwasser'} ≈ ${LON_HM2(T.next.t)}` : '–';
      return { ...sec, data: [['PEGEL WESTMINSTER', lv], ['NÄCHSTE TIDE', nx], ['BAUWERK', '7 Bögen · ≈ 250 × 26 m']] };
    }
    if (sec.live === 'ramsay') {
      // Restaurant Gordon Ramsay High: Tuesday to Saturday, 19:00–23:00 (Michelin Guide)
      const lt = new Date(state.ms + state.offset), wd = lt.getUTCDay(), hh = lt.getUTCHours() + lt.getUTCMinutes() / 60;
      const day = wd >= 2 && wd <= 6, open = day && hh >= 19 && hh < 23;
      const st = open ? 'jetzt geöffnet · bis 23:00' : day && hh < 19 ? 'öffnet heute 19:00' : 'Di–Sa 19–23 Uhr';
      return { ...sec, data: [['RESTAURANT GORDON RAMSAY HIGH', st], ['KONZEPT', '12 Plätze am Fenster · Überraschungsmenü'], ['LUCKY CAT', '60. Stock · asiatisch'],
        ['DARUNTER', 'Horizon 22 · Aussichtsetage, Eintritt frei'], ['AUFZÜGE', '8 m/s · die schnellsten Europas']] };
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
    const tags = [], open = state.explode > 0.25;
    for (const sec of SECTIONS) {
      if (open && !sec.explode && sec !== cur) continue;
      if (!open && sec.explode && sec !== cur && sec.id !== 'glocke') continue;
      if (sec.id === 'inschrift' && sec !== cur) continue;
      const p = project(anchorOf(sec)); if (!p.ok || p.x < -50 || p.x > W + 50 || p.y < -50 || p.y > 1490) continue;
      // which side the label sits on: decided once, and only changed when the point has clearly crossed the middle
      // (an anchor on the tower's axis would otherwise flip from frame to frame as the camera circles)
      const prevSide = tagSide.get(sec.id), side = prevSide && Math.abs(p.x - W / 2) < 220 ? prevSide : (p.x < W / 2 ? -1 : 1);
      tagSide.set(sec.id, side);
      const focus = sec === cur, idx = pad(SECTIONS.indexOf(sec) + 1);
      font(16, 600); const w = ctx.measureText(idx + '  ' + sec.short).width + 20, lx = p.x + side * 46;
      tags.push({ sec, p, focus, side, idx, w, lx, ly: p.y - 52, bx: side < 0 ? lx - w : lx });
    }
    tags.sort((a, b) => a.ly - b.ly);
    for (let it = 0; it < 6; it++) for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) {
      const a = tags[i], b = tags[j];
      if (a.bx < b.bx + b.w + 8 && b.bx < a.bx + a.w + 8 && Math.abs(a.ly - b.ly) < 34) { const push = (34 - Math.abs(a.ly - b.ly)) / 2; if (a.ly <= b.ly) { a.ly -= push; b.ly += push; } else { a.ly += push; b.ly -= push; } }
    }
    for (const { sec, p, focus, side, idx, w, lx, ly, bx } of tags) {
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
  function drawFocus(sec, ft) {
    const fade = ease(ft / 0.6) * (1 - ease((ft - (state.dur - 0.6)) / 0.6));
    const ap = project(anchorOf(sec));
    let b = sec.layers && !['ziffer'].includes(sec.layers[0]) ? screenBox(sec.layers) : null;
    if (!b || b[2] - b[0] > W * 0.7) b = [ap.x - 70, ap.y - 50, ap.x + 70, ap.y + 50];
    const m = 16 + 40 * (1 - ease(ft / 0.7));
    brackets(b[0] - m, b[1] - m, b[2] + m, b[3] + m, 'mauve', 0.95 * fade, 46);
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
  function drawFacts() {
    const x = 70, y = 52, w = 600, h = 392;
    panel(x, y, w, h, null);
    txt('BIG BEN', x + 22, y + 54, 'text', 42, 700);
    txt('ELIZABETH TOWER // 3D-EXPLOSIONSANSICHT', x + 22, y + 84, 'lavender', 16, 600, 'left', 0.85);
    txt('51°30′02″N  0°07′28″W  · WESTMINSTER, LONDON', x + 22, y + 110, 'overlay2', 15);
    const rows = [['BAUZEIT', '1843 – 1859'], ['ARCHITEKTEN', 'Charles Barry · A. W. N. Pugin'], ['HÖHE', '96 m · 334 Stufen'],
      ['GROSSE GLOCKE', '13,7 t · Ton E'], ['UHR IN GANG', 'seit 31. Mai 1859']];
    rows.forEach(([k, vv], i) => { const yy = y + 148 + i * 26; txt(k, x + 22, yy, 'overlay2', 15, 600); txt(vv, x + w - 22, yy, 'text', 17, 400, 'right'); });
    // the pendulum, live: a small swinging bar and its beat counter
    const px = x + 22, py = y + 300, pw = w - 44, ms = state.ms, ph = Math.sin((ms % 4000) / 4000 * Math.PI * 2);
    txt('PENDEL LIVE', px, py, 'overlay2', 15, 600); txt(`Schlag ${Math.floor(ms / 2000) % 10000}`, px + pw, py, 'subtext0', 15, 400, 'right');
    ctx.fillStyle = rgba('surface1', 0.8); ctx.fillRect(px, py + 16, pw, 6);
    ctx.fillStyle = rgba('peach', 0.95); ctx.fillRect(px + pw / 2 + ph * pw * 0.45 - 4, py + 12, 8, 14);
    ctx.fillStyle = rgba('peach', 0.25); ctx.fillRect(px + pw / 2 - 1, py + 10, 2, 18);
    const tick = (ms % 2000) < 140; txt(tick ? 'TICK' : '', px, py + 52, 'peach', 14, 700);
    txt('4,4 m · 310 kg · 2 s pro Schlag', px + pw, py + 52, 'overlay0', 13, 400, 'right');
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

  // the Westminster Quarters: five changes on a little staff; the notes light up as they are struck
  function drawQuarters(t) {
    const w = 560, h = 380, x = W - 70 - w, y = 1440 - 52 - h, ms = state.ms;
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
    drawFacts(); drawLive(t); drawChronicle(t); drawQuarters(t);
    if (state.hourMoment < 0.5) drawCard(sec, state.ft, state.index);
    drawBanner(t); drawFrame(t);
  };
}
