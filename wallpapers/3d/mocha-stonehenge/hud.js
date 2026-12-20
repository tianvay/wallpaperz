// hud.js: the cyber HUD over the 3D scene (a 2D canvas on top). Laid out on a 2560 x 1440 design grid scaled to the
// screen's height; panels keep to the edges, labels follow their stones through the 3D projection.
import * as THREE from 'three';
import { COUNT } from './stones.js';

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
const LON_FMT = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const LON_DAY = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/London', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const LON_HM = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const LOC_HM = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const LOC_DATE = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function startHud({ state, layers, camera, STONES, SECTIONS, FOCUS, WX, height, R, AXIS_AZ, azDir }) {
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block;pointer-events:none';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  let S = 1, W = 2560;   // scale from the design grid, width of the screen in design units
  const resize = () => { const dpr = devicePixelRatio || 1; cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr); S = cv.height / 1440; W = cv.width / S; };
  addEventListener('resize', resize); resize();

  const font = (px, w = 400) => { ctx.font = `${w} ${px}px ${FONT}`; };
  function txt(s, x, y, c, px = 18, w = 400, al = 'left', a = 1) { font(px, w); ctx.textAlign = al; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = rgba(c, a); ctx.fillText(s, x, y); return ctx.measureText(s).width; }
  function wrap(s, px, maxW) { font(px); const out = []; let line = ''; for (const w of s.split(' ')) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; }
  function panel(x, y, w, h, title, a = 1) {
    const k = 14; ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - k); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + k); ctx.closePath();
    ctx.fillStyle = rgba('crust', 0.6 * a); ctx.fill(); ctx.strokeStyle = rgba('lavender', 0.28 * a); ctx.lineWidth = 1.5; ctx.stroke();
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
  const v = new THREE.Vector3();
  function project(p) {
    v.set(p[0], p[1], p[2]).project(camera);
    return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * 1440, ok: v.z < 1 && v.z > -1 };
  }
  const lift = (id) => (id && layers[id] ? layers[id].lift : 0);
  const anchorOf = (sec) => {
    if (sec.live) { const d = azDir(state.sun ? state.sun.az : 180); const r = R.compass + 6; return [d.x * r, height(d.x * r, d.z * r) + 0.5, d.z * r]; }
    return [sec.anchor[0], sec.anchor[1] + height(sec.anchor[0], sec.anchor[2]) * (sec.layer ? 0 : 1) + lift(sec.layer), sec.anchor[2]];
  };
  // sample points of each layer for the focus brackets
  const pts = {};
  for (const s of STONES) { (pts[s.layer] = pts[s.layer] || []).push([s.pos[0], s.pos[1], s.pos[2], s.h || 1]); }

  // ------------------------------------------------------------------------------------------ live text
  const moonName = (m) => { const p = m.phase; return p < 0.03 || p > 0.97 ? 'Neumond' : p < 0.22 ? 'Zunehmende Sichel' : p < 0.28 ? 'Erstes Viertel' : p < 0.47 ? 'Zunehmender Mond' : p < 0.53 ? 'Vollmond' : p < 0.72 ? 'Abnehmender Mond' : p < 0.78 ? 'Letztes Viertel' : 'Abnehmende Sichel'; };
  function countdown(ms) {
    const d = Math.max(0, state.solstice.t - ms), D = Math.floor(d / 864e5), h = Math.floor(d / 36e5) % 24, m = Math.floor(d / 6e4) % 60, s = Math.floor(d / 1e3) % 60;
    return D > 0 ? `${D} T ${pad(h)} h ${pad(m)} min` : `${pad(h)}:${pad(m)}:${pad(s)}`;
  }
  function liveSection() {
    const s = state.sun, rs = state.riseSet(), win = !state.solstice.summer;
    const key = win ? rs.set : rs.rise, axis = win ? AXIS_AZ + 180 : AXIS_AZ;
    const dev = key ? key.az - axis : 0;
    const text = s.alt > 0
      ? `Die Sonne steht jetzt ${de(s.alt, 1)}° hoch im ${DIR8[Math.round(s.az / 45) % 8]}. Der gelbe Strahl zeigt ihre Richtung, die Striche Auf- und Untergang heute.`
      : `Die Sonne steht ${de(-s.alt, 1)}° unter dem Horizont. Der gelbe Strahl zeigt, wo sie gerade ist; die Striche ihren Auf- und Untergang heute.`;
    return { name: 'SONNE JETZT', text: text + ` ${win ? 'Untergang' : 'Aufgang'} heute ${de(dev, 1)}° neben der Achse.`,
      data: [[win ? 'WINTERSONNENWENDE' : 'SOMMERSONNENWENDE', 'in ' + countdown(state.ms)], ['ABWEICHUNG', `${dev >= 0 ? '+' : ''}${de(dev, 2)}°`]] };
  }

  // ------------------------------------------------------------------------------------------ parts
  const CARD = { x: 70, y: 470, w: 600, h: 300 };
  const PANELS = () => [[50, 40, 640, 740], [W - 650, 40, 600, 640], [50, 1150, 640, 260], [W - 430, 1040, 400, 380]];
  function drawTags(cur) {
    // place every tag above its anchor, then push overlapping ones apart vertically
    const tags = [];
    const open = state.explode > 0.25;
    for (const sec of SECTIONS) {
      if (sec.live || (open && !sec.explode && sec !== cur)) continue;   // while the layers float, only their tags
      const p = project(anchorOf(sec)); if (!p.ok || p.x < -50 || p.x > W + 50 || p.y < -50 || p.y > 1490) continue;
      const focus = sec === cur, side = p.x < W / 2 ? -1 : 1, idx = pad(SECTIONS.indexOf(sec) + 1);
      font(16, 600); const w = ctx.measureText(idx + '  ' + sec.short).width + 20, lx = p.x + side * 46;
      tags.push({ sec, p, focus, side, idx, w, lx, ly: p.y - 52, bx: side < 0 ? lx - w : lx });
    }
    tags.sort((a, b) => a.ly - b.ly);
    for (let it = 0; it < 6; it++) for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) {
      const a = tags[i], b = tags[j];
      if (a.bx < b.bx + b.w + 8 && b.bx < a.bx + a.w + 8 && Math.abs(a.ly - b.ly) < 34) { const push = (34 - Math.abs(a.ly - b.ly)) / 2; if (a.ly <= b.ly) { a.ly -= push; b.ly += push; } else { a.ly += push; b.ly -= push; } }
    }
    for (const { sec, p, focus, side, idx, w, lx, ly, bx } of tags) {
      if (PANELS().some(([x, y, pw, ph]) => bx < x + pw && bx + w > x && ly + 14 > y && ly - 14 < y + ph)) continue;   // never under a panel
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
  function drawFocus(sec, ft, t) {
    const fade = ease(ft / 0.6) * (1 - ease((ft - (FOCUS - 0.6)) / 0.6));
    const ap = project(anchorOf(sec));
    // brackets round the focused layer (or round the anchor for the ground features)
    let x0 = ap.x - 60, y0 = ap.y - 40, x1 = ap.x + 60, y1 = ap.y + 40;
    const ids = sec.layers || [];
    if (ids.length) {
      x0 = y0 = 1e9; x1 = y1 = -1e9;
      for (const id of ids) for (const q of pts[id] || []) for (const yy of [0, q[3]]) {
        const p = project([q[0], q[1] + yy + lift(id), q[2]]); if (!p.ok) continue;
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      }
      if (x0 > x1) { x0 = ap.x - 60; x1 = ap.x + 60; y0 = ap.y - 40; y1 = ap.y + 40; }
    }
    const m = 16 + 40 * (1 - ease(ft / 0.7));
    brackets(x0 - m, y0 - m, x1 + m, y1 + m, 'mauve', 0.95 * fade, 46);
    txt(`${Math.round(x1 - x0)}×${Math.round(y1 - y0)}`, x1 + m, y1 + m + 22, 'overlay2', 14, 400, 'right', 0.7 * fade);
    // leader to the card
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
  function drawCard(sec, ft, i) {
    const a = ease(ft / 0.4) * (1 - ease((ft - (FOCUS - 0.5)) / 0.5)), { x, y, w, h } = CARD;
    const s = sec.live ? { ...sec, ...liveSection() } : sec;
    panel(x, y, w, h, `ABSCHNITT ${pad(i + 1)} / ${SECTIONS.length}${sec.explode ? '  ·  EXPLOSIONSANSICHT' : ''}`, a);
    const typed = Math.floor(clamp(ft - 0.9, 0, 99) * 60);
    txt(s.name.slice(0, Math.floor(clamp(ft - 0.5, 0, 99) * 30)), x + 22, y + 94, 'mauve', 32, 700, 'left', a);
    const lines = wrap(s.text, 18, w - 44); let used = 0;
    lines.forEach((ln, k) => {
      const show = ln.slice(0, clamp(typed - used, 0, ln.length)); used += ln.length;
      txt(show, x + 22, y + 132 + k * 26, 'subtext1', 18, 400, 'left', a);
      if (show.length < ln.length && show.length > 0 && Math.floor(ft * 4) % 2) { font(18); ctx.fillStyle = rgba('teal', a); ctx.fillRect(x + 24 + ctx.measureText(show).width, y + 117 + k * 26, 10, 19); }
    });
    const dy = y + 132 + lines.length * 26 + 22, da = a * ease((typed - used) / 30);
    s.data.forEach(([k, vv], j) => { txt(k, x + 22, dy + j * 28, 'overlay2', 15, 600, 'left', da); txt(vv, x + w - 22, dy + j * 28, 'teal', 17, 600, 'right', da); ctx.fillStyle = rgba('overlay0', 0.35 * da); ctx.fillRect(x + 22, dy + j * 28 + 8, w - 44, 1); });
  }

  // ------------------------------------------------------------------------------------------ panels
  function drawFacts() {
    const x = 70, y = 52, w = 600, h = 392;
    panel(x, y, w, h, null);
    txt('STONEHENGE', x + 22, y + 54, 'text', 42, 700);
    txt('OBJEKTANALYSE // 3D-EXPLOSIONSANSICHT', x + 22, y + 84, 'lavender', 16, 600, 'left', 0.85);
    txt('51°10′44″N  1°49′34″W  · WILTSHIRE, ENGLAND', x + 22, y + 110, 'overlay2', 15);
    const rows = [['BAUZEIT', '≈ 3000 – 1600 v. Chr.'], ['SARSENS', 'West Woods, 25 km'], ['BLAUSTEINE', 'Preseli, Wales, 225 km'],
      ['SONNENACHSE', '49,95° · 229,95°'], ['WELTERBE', 'UNESCO seit 1986']];
    rows.forEach(([k, vv], i) => { const yy = y + 148 + i * 26; txt(k, x + 22, yy, 'overlay2', 15, 600); txt(vv, x + w - 22, yy, 'text', 17, 400, 'right'); });
    // inventory of the stones in this model: standing, fallen, stumps, missing
    const yb = y + 300, tot = STONES.length, bw = w - 44;
    txt('INVENTAR IM MODELL', x + 22, yb, 'overlay2', 15, 600); txt(`${tot} Positionen`, x + w - 22, yb, 'subtext0', 15, 400, 'right');
    const parts = [['stand', 'STEHT', 'teal'], ['lean', 'GENEIGT', 'sky'], ['fallen', 'LIEGT', 'peach'], ['stump', 'STUMPF', 'yellow'], ['missing', 'FEHLT', 'lavender']];
    let bx = x + 22;
    for (const [k, , c] of parts) { const n = COUNT[k] || 0, ww = bw * n / tot; ctx.fillStyle = rgba(c, k === 'missing' ? 0.35 : 0.85); ctx.fillRect(bx, yb + 12, Math.max(0, ww - 2), 8); bx += ww; }
    bx = x + 22;
    for (const [k, label, c] of parts) { const n = COUNT[k] || 0; const tw = txt(`${label} ${n}`, bx, yb + 44, c, 13, 600, 'left', 0.95); bx += tw + 18; }
    txt('Fehlende Steine als Hologramm am alten Platz', x + 22, yb + 70, 'overlay0', 13);
  }

  function drawLive(t) {
    const w = 560, x = W - 70 - w, y = 52, h = 610, ms = state.ms, d = new Date(ms), s = state.sun, M = state.moon;
    panel(x, y, w, h, 'LIVE // STONEHENGE');
    const [hh, mm, ss] = LON_FMT.format(d).split(':');
    txt(`${hh}:${mm}`, x + 22, y + 118, 'text', 62, 700); font(62, 700); const cw = ctx.measureText(`${hh}:${mm}`).width;
    txt(`:${ss}`, x + 26 + cw, y + 118, 'lavender', 28, 600);
    txt(LON_DAY.format(d).replace(',', ''), x + w - 22, y + 80, 'subtext0', 17, 400, 'right');
    txt(`Ortszeit · bei dir ${LOC_HM.format(d)}`, x + w - 22, y + 112, 'overlay1', 14, 400, 'right');
    rule(x + 22, y + 140, w - 44);
    // the solstice countdown
    const sol = state.solstice, win = !sol.summer;
    txt(win ? 'WINTERSONNENWENDE' : 'SOMMERSONNENWENDE', x + 22, y + 172, 'peach', 16, 700);
    txt(LOC_DATE.format(new Date(sol.t)).replace(',', ''), x + w - 22, y + 172, 'subtext0', 15, 400, 'right');
    txt(countdown(ms), x + 22, y + 214, 'text', 34, 700);
    const rs = state.riseSet(), key = win ? rs.set : rs.rise, axis = win ? AXIS_AZ + 180 : AXIS_AZ;
    txt(`${win ? 'Untergang' : 'Aufgang'} heute ${key ? de(key.az, 1) + '°' : '–'}  ·  Achse ${de(axis, 2)}°`, x + 22, y + 242, 'subtext0', 15);
    rule(x + 22, y + 262, w - 44);
    // sun and moon
    txt('SONNE', x + 22, y + 292, 'overlay2', 15, 600);
    txt(`${de(s.alt, 1)}°  ·  AZ ${de(s.az, 0)}°`, x + 22, y + 318, s.alt > 0 ? 'yellow' : 'overlay1', 19, 700);
    txt(`↑ ${rs.rise ? LON_HM.format(new Date(rs.rise.t)) : '–'}   ↓ ${rs.set ? LON_HM.format(new Date(rs.set.t)) : '–'}`, x + 22, y + 342, 'subtext0', 15);
    txt('MOND', x + 300, y + 292, 'overlay2', 15, 600);
    txt(`${moonName(M)}`, x + 300, y + 318, 'lavender', 17, 600);
    txt(`${de(M.lit * 100, 0)} % · ${M.alt > 0 ? 'über' : 'unter'} Horizont`, x + 300, y + 342, 'subtext0', 15);
    // moon glyph with its phase
    const gx = x + w - 48, gy = y + 314, r = 20;
    ctx.fillStyle = rgba('surface1', 0.9); ctx.beginPath(); ctx.arc(gx, gy, r, 0, 7); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(gx, gy, r, 0, 7); ctx.clip(); ctx.fillStyle = rgba('rosewater', 0.95);
    const k = Math.cos(M.phase * 2 * Math.PI), dir = M.waxing ? 1 : -1;
    ctx.beginPath(); ctx.arc(gx, gy, r, -Math.PI / 2, Math.PI / 2, dir < 0); ctx.ellipse(gx, gy, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, (k > 0) === (dir > 0)); ctx.fill(); ctx.restore();
    rule(x + 22, y + 364, w - 44);
    // weather
    txt('WETTER', x + 22, y + 394, 'overlay2', 15, 600);
    const wd = WX.data;
    if (wd) {
      const old = Date.now() - wd.at > 2 * 36e5, a = old ? 0.5 : 1;
      txt(deg(wd.temp), x + 22, y + 442, 'text', 42, 700, 'left', a); font(42, 700); const tw = ctx.measureText(deg(wd.temp)).width;
      txt('C', x + 26 + tw, y + 442, 'overlay2', 20, 600, 'left', a);
      txt(wd.desc.length > 26 ? wd.desc.slice(0, 25) + '…' : wd.desc, x + 150, y + 422, 'subtext1', 17, 400, 'left', a);
      txt(`gefühlt ${deg(wd.feels)} · ${Math.round(wd.hum)} % · Wolken ${Math.round(wd.cloud ?? 0)} %`, x + 150, y + 446, 'subtext0', 14, 400, 'left', a);
      const at = new Date(wd.at);
      txt(`Wind ${Math.round(wd.wind)} km/h ${DIR8[Math.round(wd.dir / 45) % 8]} · Sicht ${de(wd.vis ?? 10, 0)} km · ${pad(at.getHours())}:${pad(at.getMinutes())} ${wd.src}`, x + 22, y + 476, 'overlay0', 13, 400, 'left', a);
    } else txt(WX.busy ? 'wird geladen …' : 'keine Verbindung', x + 22, y + 432, 'overlay1', 16);
    rule(x + 22, y + 496, w - 44);
    // the explode state as a gauge
    txt('EXPLOSION', x + 22, y + 528, 'overlay2', 15, 600);
    ctx.fillStyle = rgba('surface1', 0.8); ctx.fillRect(x + 160, y + 518, w - 182, 8);
    ctx.fillStyle = rgba('mauve', 0.9); ctx.fillRect(x + 160, y + 518, (w - 182) * state.explode, 8);
    txt('SPREIZUNG', x + 22, y + 560, 'overlay2', 15, 600);
    txt(`${de(layers.altar.lift, 1)} m`, x + w - 22, y + 560, 'mauve', 17, 600, 'right');
    txt(`TAKT ${pad(state.index + 1)}/${SECTIONS.length} · ${de(FOCUS - state.ft, 0)} s`, x + 22, y + 590, 'overlay0', 13);
  }

  const CHRON = [[-3000, 'Graben', 'und Wall'], [-2500, 'Sarsens', 'Trilithen'], [-2300, 'Blausteine', 'umgesetzt'], [-1600, 'Y/Z-', 'Gruben']];
  const MODERN = [[1797, 'Trilith 57/58 stürzt'], [1900, 'Stein 22 und Sturz 122 fallen'], [1901, 'Stein 56 aufgerichtet'],
    [1958, 'Trilith 57/58 neu errichtet'], [1986, 'UNESCO-Welterbe'], [2024, 'Altarstein: Schottland?']];
  function drawChronicle(t) {
    const x = 70, y = 1170, w = 600, h = 218;
    panel(x, y, w, h, 'CHRONIK');
    // prehistory on a time line, the modern centuries as a list
    const ly = y + 128, a0 = x + 38, a1 = x + 262, XA = (yr) => a0 + (yr + 3000) / 1400 * (a1 - a0);
    ctx.fillStyle = rgba('overlay0', 0.6); ctx.fillRect(a0 - 10, ly, a1 - a0 + 20, 2);
    const cyc = (t % 24) / 24;
    CHRON.forEach(([yr, l1, l2], i) => {
      const px = XA(yr), on = i / 10 <= cyc, up = i % 2 === 0;
      ctx.fillStyle = rgba(on ? 'peach' : 'surface2', 1); ctx.beginPath(); ctx.arc(px, ly + 1, on ? 5 : 4, 0, 7); ctx.fill();
      txt(`${-yr}`, px, up ? ly - 14 : ly + 26, on ? 'peach' : 'overlay1', 13, 600, 'center');
      txt(l1, px, up ? ly - 46 : ly + 44, on ? 'subtext1' : 'overlay0', 12, 400, 'center');
      txt(l2, px, up ? ly - 31 : ly + 59, on ? 'subtext1' : 'overlay0', 12, 400, 'center');
    });
    txt('v. Chr.', a1 + 6, ly + 26, 'overlay0', 12, 400, 'right');
    ctx.fillStyle = rgba('lavender', 0.18); ctx.fillRect(x + 292, y + 62, 1.2, h - 80);
    MODERN.forEach(([yr, label], i) => {
      const on = (i + 4) / 10 <= cyc, yy = y + 82 + i * 22;
      txt(String(yr), x + 310, yy, on ? 'peach' : 'overlay1', 13, 600);
      txt(label, x + 358, yy, on ? 'subtext1' : 'overlay0', 13);
    });
  }

  function drawPlan(t) {   // bottom right: the ground plan seen from above, with the axis, the sun and the camera
    const r = 150, cx = W - 70 - r - 20, cy = 1440 - 60 - r - 20, sc = r / 82;
    panel(cx - r - 20, cy - r - 60, 2 * r + 40, 2 * r + 80, 'GRUNDRISS · LIVE');
    const P2 = (x, z) => [cx + x * sc, cy + z * sc];
    ctx.strokeStyle = rgba('lavender', 0.25); ctx.lineWidth = 1;
    for (const rr of [R.ditch, R.aubrey, R.compass]) { ctx.beginPath(); ctx.arc(cx, cy, rr * sc, 0, 7); ctx.stroke(); }
    // axis and the sun
    const ax = azDir(AXIS_AZ);
    ctx.strokeStyle = rgba('peach', 0.7); ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(...P2(-ax.x * 80, -ax.z * 80)); ctx.lineTo(...P2(ax.x * 80, ax.z * 80)); ctx.stroke(); ctx.setLineDash([]);
    const rs = state.riseSet();
    for (const k of ['rise', 'set']) if (rs[k]) { const d = azDir(rs[k].az); ctx.strokeStyle = rgba('yellow', 0.5); ctx.beginPath(); ctx.moveTo(...P2(d.x * 66, d.z * 66)); ctx.lineTo(...P2(d.x * 80, d.z * 80)); ctx.stroke(); }
    const sd = azDir(state.sun.az);
    ctx.strokeStyle = rgba('yellow', state.sun.alt > 0 ? 0.95 : 0.4); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(...P2(sd.x * 82, sd.z * 82)); ctx.stroke();
    ctx.fillStyle = rgba('yellow', state.sun.alt > 0 ? 1 : 0.4); ctx.beginPath(); ctx.arc(...P2(sd.x * 82, sd.z * 82), 5, 0, 7); ctx.fill();
    const md = azDir(state.moon.az); ctx.fillStyle = rgba('lavender', state.moon.alt > 0 ? 0.9 : 0.3); ctx.beginPath(); ctx.arc(...P2(md.x * 82, md.z * 82), 4, 0, 7); ctx.fill();
    // stones
    for (const s of STONES) {
      const c = s.state === 'missing' ? 'lavender' : s.state === 'stand' ? 'teal' : s.state === 'stump' ? 'yellow' : s.state === 'lean' ? 'sky' : 'peach';
      const [px, py] = P2(s.pos[0], s.pos[2]);
      ctx.save(); ctx.translate(px, py); ctx.rotate(-s.rot[1]);
      const ww = Math.max(2, s.w * sc), dd = Math.max(1.5, (s.rot[0] ? s.h : s.d) * sc * (s.rot[0] ? 0.9 : 1));
      if (s.state === 'missing') { ctx.strokeStyle = rgba(c, 0.5); ctx.lineWidth = 0.8; ctx.strokeRect(-ww / 2, -dd / 2, ww, dd); }
      else { ctx.fillStyle = rgba(c, 0.85); ctx.fillRect(-ww / 2, s.rot[0] > 0 ? 0 : s.rot[0] < 0 ? -dd : -dd / 2, ww, dd); }
      ctx.restore();
    }
    // the camera and where it looks
    const cp = camera.position, [qx, qy] = P2(cp.x, cp.z), dir = new THREE.Vector3(); camera.getWorldDirection(dir);
    const ca = Math.atan2(dir.z, dir.x), fov = camera.fov * camera.aspect * Math.PI / 360;
    ctx.fillStyle = rgba('mauve', 0.14); ctx.beginPath(); ctx.moveTo(qx, qy); ctx.arc(qx, qy, 70, ca - fov / 1.3, ca + fov / 1.3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgba('mauve', 1); ctx.beginPath(); ctx.arc(qx, qy, 4.5, 0, 7); ctx.fill();
    for (const [lbl, az] of [['N', 0], ['O', 90], ['S', 180], ['W', 270]]) { const d = azDir(az); txt(lbl, ...P2(d.x * 72, d.z * 72 + 4), 'lavender', 13, 700, 'center', 0.8); }
  }

  function drawFrame(t) {
    brackets(24, 22, W - 24, 1418, 'lavender', 0.3, 60);
    if (state.axis > 0.2) {   // the solstice moment
      const a = ease((state.axis - 0.2) / 0.5), cx = W / 2, y = 150, ne = state.axisNE;
      const s1 = ne ? 'SONNENAUFGANG ÜBER DER ACHSE' : 'SONNENUNTERGANG IN DER ACHSE', s2 = ne ? 'Blick vom Altarstein zum Heel Stone · Nordost' : 'Blick durch den Großen Trilithen · Südwest';
      font(30, 700); const w = Math.max(ctx.measureText(s1).width, 380) + 80;
      ctx.fillStyle = rgba('crust', 0.6 * a); ctx.fillRect(cx - w / 2, y - 46, w, 92);
      brackets(cx - w / 2, y - 46, cx + w / 2, y + 46, 'peach', 0.9 * a, 18);
      txt(s1, cx, y, 'peach', 30, 700, 'center', a);
      txt(s2 + `  ·  Sonne ${de(state.sun.alt, 1)}° · AZ ${de(state.sun.az, 1)}°`, cx, y + 30, 'subtext1', 16, 400, 'center', a);
    }
    txt('● LIVE-HIMMEL', 720, 52, Math.floor(t * 2) % 2 ? 'teal' : 'overlay0', 14, 600);
    txt(`MODELL: STONEHENGE HEUTE  ·  ${STONES.length} STEINPOSITIONEN  ·  NORDEN OBEN IM GRUNDRISS`, 880, 52, 'overlay1', 14, 600);
  }

  return function hud(t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    if (!state.sun) return;
    ctx.setTransform(S, 0, 0, S, 0, 0);
    const sec = state.section;
    drawFocus(sec, state.ft, t);
    drawTags(sec);
    drawFacts(); drawLive(t); drawChronicle(t); drawPlan(t);
    drawCard(sec, state.ft, state.index);
    drawFrame(t);
  };
}
