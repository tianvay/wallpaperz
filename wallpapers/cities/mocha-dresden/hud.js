// hud.js: the cyber HUD over Mocha Dresden (a 2D canvas on top), on a 2560 x 1440 design grid scaled to the screen's
// height. Left: the place shown (facts, the card with its story); right: live Dresden (time, the Elbe, sun and moon,
// weather, the Semperoper tonight, trams and steamers); bottom right: the gauge over the last 24 hours.
import * as THREE from 'three';
import { LAT, LON, riseSet } from './astro.js';
import { WEB, PEGEL, showsOn } from './live.js';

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
const TZ = 'Europe/Berlin';
const DD_DAY = new Intl.DateTimeFormat('de-DE', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const DD_HM = new Intl.DateTimeFormat('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const LOC_HM = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function startHud({ state, camera, CITY, SECTIONS, WX, MW }) {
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
  const v = new THREE.Vector3();
  function project(p) { v.copy(p).project(camera); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * 1440, ok: v.z < 1 && v.z > -1 }; }
  function local(x, y, z) { return CITY.localToWorld(new THREE.Vector3(x, y, z)); }
  const anchorOf = (sec) => local(sec.anchor[0], sec.anchor[1], sec.anchor[2]);

  // ------------------------------------------------------------------------------------------ live text
  const ddDay = (ms) => new Date(ms + state.offset).toISOString().slice(0, 10);
  const pegelText = () => PEGEL.cm === null ? (PEGEL.src === 'keine Verbindung' ? 'nicht erreichbar' : 'wird geladen …')
    : `${de(PEGEL.cm)} cm · ${PEGEL.trend > 1 ? 'steigend ▲' : PEGEL.trend < -1 ? 'fallend ▼' : 'gleichbleibend'}`;
  const pegelVsMean = () => PEGEL.cm === null ? '–' : `${PEGEL.cm >= MW ? '+' : '−'}${de(Math.abs(PEGEL.cm - MW))} cm zum Mittel${PEGEL.q ? ` · ${de(PEGEL.q)} m³/s` : ''}`;
  function semperToday() {
    const list = showsOn(ddDay(state.ms));
    if (!list) return null;
    return list.filter((s) => /Semperoper/i.test(s.venue) || !s.venue);
  }
  function liveSection(sec) {
    if (sec.live === 'semper') {
      const list = showsOn(ddDay(state.ms));
      if (!list) return { ...sec, data: [['HEUTE', 'Spielplan nur in der App'], ['QUELLE', 'semperoper.de']] };
      if (!list.length) return { ...sec, data: [['HEUTE', 'keine Vorstellung'], ['QUELLE', 'semperoper.de · live']] };
      return { ...sec, data: [...list.slice(0, 3).map((s, i) => [i ? '' : 'HEUTE', `${s.at.slice(11, 16)} · ${cut(s.title, 26)} · ${s.cat}`]), ['QUELLE', 'semperoper.de · live']] };
    }
    if (sec.live === 'pegel' || sec.live === 'elbe') {
      const st = state.steamers;
      return { ...sec, data: [['PEGEL DRESDEN', pegelText()], ['ABWEICHUNG', pegelVsMean()], ...(sec.live === 'elbe' ? [['DAMPFER', st && st.running ? 'unterwegs' : st && st.season ? 'liegen an · Fahrten 9–19 Uhr' : 'Winterpause · liegen am Terrassenufer']] : [])] };
    }
    if (sec.live === 'market') {
      const m = state.market; if (!m) return sec;
      const f = (d) => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' });
      return { ...sec, data: [['STATUS', m.now ? 'geöffnet · die Pyramide dreht sich' : m.on ? 'geschlossen · öffnet wieder' : 'nicht in der Saison'], ...(m.on ? [['HEUTE', m.hours]] : []), ['TERMIN ' + m.y, `${f(m.open)} – ${f(m.close)}`]] };
    }
    return sec;
  }

  // ------------------------------------------------------------------------------------------ labels and focus
  const CARD = { x: 70, y: 470, w: 600, h: 300 };
  const PANELS = () => [[50, 40, 640, 740], [W - 650, 40, 600, 760], [50, 1090, 640, 320], [W - 650, 1020, 600, 390]];
  const tagSide = new Map();
  function drawTags(cur) {
    // only the places near the one shown get a label, up to eight, the nearest first; a label that still overlaps another
    // after they have been spread out is left out
    const tags = [], curD = anchorOf(cur).distanceTo(camera.position), reach = Math.max(curD * 1.7, 350), seen = new Set();
    for (const sec of SECTIONS) {
      if (sec.id === 'dresden' || sec.id === 'elbe' || seen.has(sec.short)) continue;
      seen.add(sec.short);
      const wp = anchorOf(sec), dist = wp.distanceTo(camera.position);
      if (sec !== cur && dist > reach) continue;
      const p = project(wp); if (!p.ok || p.x < -50 || p.x > W + 50 || p.y < -50 || p.y > 1490) continue;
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
  // a building's outline drawn as a glowing prism: bottom and top rings and the corners between them
  function drawPrism(pr, fade, ft) {
    const col = pr.col || 'mauve';
    const grow = ease(ft / 0.9), yc = (pr.y0 + pr.y1) / 2, y0 = yc + (pr.y0 - yc) * grow, y1 = yc + (pr.y1 - yc) * grow;
    const P = pr.pts, n = P.length, cam = CITY.worldToLocal(camera.position.clone());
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
        if ((f || fPrev) === vis && (n < 40 || i % 3 === 0)) seg(lo[i], hi[i]);
      }
    };
    ctx.lineJoin = 'round';
    lines(false); ctx.strokeStyle = rgba(col, 0.22 * fade); ctx.lineWidth = 1.2; ctx.setLineDash([4, 6]); ctx.stroke();
    lines(true); ctx.strokeStyle = rgba(col, 0.25 * fade); ctx.lineWidth = 8; ctx.setLineDash([]); ctx.stroke();
    ctx.strokeStyle = rgba(col, 0.95 * fade); ctx.lineWidth = 2; ctx.setLineDash([14, 8]); ctx.lineDashOffset = -ft * 30; ctx.stroke();
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
    ctx.fillStyle = rgba(col, 0.3 * fade * grow);
    for (let i = 0; i < n; i++) if (front[i]) {
      const a = lo[i], b = lo[(i + 1) % n], c = hi[(i + 1) % n], d = hi[i];
      if (a.ok && b.ok && c.ok && d.ok) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill(); }
    }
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
    const m = new THREE.Mesh(g, zoneMat); m.renderOrder = 5; m.frustumCulled = false; m.visible = false; CITY.add(m);
    zones.set(pts, m); return m;
  }
  let zoneOn = null;
  function drawZone(pts, fade, ft) {
    const m = zoneMesh(pts);
    m.visible = true; zoneOn = m;
    zoneMat.uniforms.op.value = fade * ease(ft / 1.2); zoneMat.uniforms.t.value = ft;
  }
  function drawFocus(sec, ft) {
    if (zoneOn && zoneOn !== zones.get(sec.zone)) zoneOn.visible = false;
    const fade = ease(ft / 0.6) * (1 - ease((ft - (state.dur - 0.6)) / 0.6));
    const ap = project(anchorOf(sec));
    if (sec.zone) drawZone(sec.zone, fade, ft);
    else if (sec.prism) drawPrism(sec.prism, fade, ft);
    else if (ap.ok) { const m = 16 + 40 * (1 - ease(ft / 0.7)); brackets(ap.x - 70 - m, ap.y - 50 - m, ap.x + 70 + m, ap.y + 50 + m, 'mauve', 0.95 * fade, 46); }
    if (!ap.ok) return;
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
    panel(x, y, w, h, `ABSCHNITT ${pad(i + 1)} / ${SECTIONS.length}`, a);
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

  // ------------------------------------------------------------------------------------------ the facts panel
  const KX = 111320 * Math.cos(LAT * Math.PI / 180), KZ = 110540;
  function dms(v, pos, neg) { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60); return `${d}°${pad(m)}′${pad(Math.min(59, s))}″${v >= 0 ? pos : neg}`; }
  const coordOf = ([x, z]) => `${dms(LAT - z / KZ, 'N', 'S')}  ${dms(LON + x / KX, 'E', 'W')}`;
  let factsKey = null, factsT = 0, rsCache = null;
  function bar(px, py, pw, spans, mark, color) {
    ctx.fillStyle = rgba('surface1', 0.8); ctx.fillRect(px, py + 16, pw, 6);
    for (const [a, b, c, al] of spans) { ctx.fillStyle = rgba(c, al); ctx.fillRect(px + pw * clamp(a, 0, 1), py + 16, pw * (clamp(b, 0, 1) - clamp(a, 0, 1)), 6); }
    if (mark !== null) { ctx.fillStyle = rgba(color, 0.95); ctx.fillRect(px + pw * clamp(mark, 0, 1) - 4, py + 12, 8, 14); }
  }
  function drawFacts() {
    const x = 70, y = 52, w = 600, h = 392, sec = state.section, F = sec.facts, key = sec.id + sec.name;
    if (key !== factsKey) { factsKey = key; factsT = state.t; }
    const a = ease((state.t - factsT) / 0.7);
    panel(x, y, w, h, null);
    const px = x + 22, py = y + 300, pw = w - 44, ms = state.ms;
    font(42, 700); const big = ctx.measureText(F.title).width > w - 44 ? 32 : 42;
    txt(F.title, x + 22, y + 54, 'text', big, 700, 'left', a);
    txt(F.sub, x + 22, y + 84, 'lavender', 16, 600, 'left', 0.85 * a);
    txt(`${coordOf(F.at)}  · ${F.where}`, x + 22, y + 110, 'overlay2', 15, 400, 'left', a);
    F.rows.forEach(([k, vv], i) => { const yy = y + 148 + i * 26; txt(k, x + 22, yy, 'overlay2', 15, 600, 'left', a); txt(vv, x + w - 22, yy, 'text', 17, 400, 'right', a); });
    const lt = new Date(ms + state.offset), hNow = (lt.getUTCHours() + lt.getUTCMinutes() / 60) / 24;
    const hm = (t) => { const d = new Date(t + state.offset); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
    const hOf = (t) => { const d = new Date(t + state.offset); return (d.getUTCHours() + d.getUTCMinutes() / 60) / 24; };
    const scale = (l, m, r) => { txt(l, px, py + 52, 'overlay0', 13, 400, 'left', a); txt(m, px + pw / 2, py + 52, 'overlay0', 13, 400, 'center', a); txt(r, px + pw, py + 52, 'overlay0', 13, 400, 'right', a); };
    if (F.strip === 'day') {
      const day0 = Math.floor(ms / 864e5); if (!rsCache || rsCache.d !== day0) rsCache = { d: day0, v: riseSet(ms) };
      const rs = rsCache.v, r = rs.rise ? hOf(rs.rise.t) : 0.33, s = rs.set ? hOf(rs.set.t) : 0.67;
      txt('TAG IN DRESDEN', px, py, 'overlay2', 15, 600, 'left', a);
      txt(rs.rise && rs.set ? `Sonne ↑ ${hm(rs.rise.t)} · ↓ ${hm(rs.set.t)}` : '', px + pw, py, 'subtext0', 15, 400, 'right', a);
      bar(px, py, pw, [[r, s, 'yellow', 0.45]], hNow, 'peach'); scale('0', '12', '24 Uhr');
    } else if (F.strip === 'pegel') {
      const lo = 0, hi = 1000;
      txt('PEGEL LIVE', px, py, 'overlay2', 15, 600, 'left', a);
      txt(pegelText(), px + pw, py, 'subtext0', 15, 400, 'right', a);
      bar(px, py, pw, [[0, MW / hi, 'blue', 0.35], [500 / hi, 1, 'red', 0.25]], PEGEL.cm === null ? null : (PEGEL.cm - lo) / (hi - lo), 'teal');
      scale('0', 'Alarmstufe 1 ab 400 cm', '10 m');
    } else if (F.strip === 'shows') {
      const list = showsOn(ddDay(ms));
      txt('HEUTE ABEND', px, py, 'overlay2', 15, 600, 'left', a);
      const next = list && list.find((s) => Date.parse(s.at + '+00:00') - state.offset > ms - 3 * 36e5);
      txt(!list ? 'Spielplan nur in der App' : !list.length ? 'keine Vorstellung' : next ? cut(`${next.at.slice(11, 16)} ${next.title}`, 40) : 'Vorstellungen vorbei', px + pw, py, 'subtext0', 15, 400, 'right', a);
      const spans = (list || []).map((s) => { const h0 = +s.at.slice(11, 13) + +s.at.slice(14, 16) / 60; return [h0 / 24, (h0 + 3) / 24, 'mauve', 0.6]; });
      bar(px, py, pw, spans, hNow, 'peach'); scale('0', '12', 'Quelle: semperoper.de');
    } else if (F.strip === 'market') {
      const m = state.market;
      txt('ADVENT', px, py, 'overlay2', 15, 600, 'left', a);
      if (m) {
        const y0 = Date.UTC(m.y, 10, 15), y1 = Date.UTC(m.y, 11, 31), f = (d) => (d - y0) / (y1 - y0), dnow = Date.UTC(lt.getUTCFullYear(), lt.getUTCMonth(), lt.getUTCDate());
        const left = Math.round((m.close - dnow) / 864e5);
        txt(m.on ? (left > 0 ? `noch ${left} Tag${left === 1 ? '' : 'e'} bis Heiligabend` : 'Heiligabend · letzter Tag') : 'Markt geschlossen', px + pw, py, m.on ? 'green' : 'subtext0', 15, 400, 'right', a);
        bar(px, py, pw, [[f(m.open), f(m.close) + 1 / 46, 'peach', 0.6]], f(dnow) + 0.5 / 46, 'yellow');
        scale('15. Nov.', '', '31. Dez.');
      }
    } else if (F.strip === 'hours') {
      const H = F.hours, wd = lt.getUTCDay(), md = `${pad(lt.getUTCMonth() + 1)}-${pad(lt.getUTCDate())}`, shut = (H.closed || []).includes(md);
      const today = shut ? null : H.days[wd], hh = hNow * 24, spans = today ? [[today[0] / 24, today[1] / 24, 'peach', 0.6]] : [];
      const open = today && hh >= today[0] && hh < today[1];
      const fmt = (v) => `${pad(Math.floor(v))}:${pad(Math.round((v % 1) * 60))}`;
      txt(H.label, px, py, 'overlay2', 15, 600, 'left', a);
      txt(open ? `jetzt geöffnet · bis ${fmt(today[1])}` : shut ? 'heute geschlossen' : !today ? 'heute Ruhetag' : hh < today[0] ? `öffnet heute ${fmt(today[0])}` : 'heute geschlossen', px + pw, py, open ? 'green' : 'subtext0', 15, 400, 'right', a);
      bar(px, py, pw, spans, hNow, 'peach'); scale('0', '12', `Quelle: ${H.src}`);
    }
  }

  // ------------------------------------------------------------------------------------------ live Dresden
  function drawLive(t) {
    const w = 560, x = W - 70 - w, y = 52, h = 720, ms = state.ms, d = new Date(ms), s = state.sun, M = state.moon;
    panel(x, y, w, h, 'LIVE // DRESDEN');
    const lt = new Date(ms + state.offset), hh = pad(lt.getUTCHours()), mm = pad(lt.getUTCMinutes()), ss = pad(lt.getUTCSeconds());
    txt(`${hh}:${mm}`, x + 22, y + 118, 'text', 62, 700); font(62, 700); const cw = ctx.measureText(`${hh}:${mm}`).width;
    txt(`:${ss}`, x + 26 + cw, y + 118, 'lavender', 28, 600);
    txt(DD_DAY.format(d).replace(',', ''), x + w - 22, y + 80, 'subtext0', 17, 400, 'right');
    txt(`Ortszeit ${state.offset > 36e5 ? 'MESZ' : 'MEZ'} · bei dir ${LOC_HM.format(d)}`, x + w - 22, y + 112, 'overlay1', 14, 400, 'right');
    rule(x + 22, y + 140, w - 44);
    // the Elbe
    txt('ELBE · PEGEL DRESDEN', x + 22, y + 172, 'peach', 16, 700);
    txt(PEGEL.cm === null ? '–' : `${de(PEGEL.cm)} cm`, x + 22, y + 214, 'text', 34, 700);
    txt(PEGEL.cm === null ? pegelText() : `${PEGEL.trend > 1 ? '▲' : PEGEL.trend < -1 ? '▼' : '■'} ${PEGEL.trend >= 0 ? '+' : '−'}${de(Math.abs(PEGEL.trend))} cm in 3 h`, x + 220, y + 200, PEGEL.trend > 1 ? 'yellow' : 'subtext0', 16, 600);
    txt(pegelVsMean(), x + 220, y + 222, 'overlay1', 14);
    txt(PEGEL.at ? `Stand ${DD_HM.format(new Date(PEGEL.at))}` : '', x + w - 22, y + 172, 'overlay0', 13, 400, 'right');
    rule(x + 22, y + 244, w - 44);
    // the Semperoper tonight
    txt('SEMPEROPER HEUTE', x + 22, y + 274, 'overlay2', 15, 600);
    const list = semperToday();
    if (!list) txt('Spielplan nur in der App', x + 22, y + 302, 'overlay1', 16);
    else if (!list.length) txt('keine Vorstellung im großen Haus', x + 22, y + 302, 'overlay1', 16);
    else list.slice(0, 2).forEach((sh, i) => { txt(sh.at.slice(11, 16), x + 22, y + 302 + i * 26, 'mauve', 17, 700); txt(cut(`${sh.title} · ${sh.cat}`, 40), x + 100, y + 302 + i * 26, 'subtext1', 16); });
    rule(x + 22, y + 362, w - 44);
    // sun and moon
    txt('SONNE', x + 22, y + 392, 'overlay2', 15, 600);
    txt(`${de(s.alt, 1)}°  ·  AZ ${de(s.az, 0)}°`, x + 22, y + 418, s.alt > 0 ? 'yellow' : 'overlay1', 19, 700);
    txt('MOND', x + 300, y + 392, 'overlay2', 15, 600);
    txt(`${de(M.lit * 100, 0)} % · ${M.alt > 0 ? 'über' : 'unter'} Horizont`, x + 300, y + 418, 'lavender', 16, 600);
    rule(x + 22, y + 438, w - 44);
    // weather
    txt('WETTER', x + 22, y + 468, 'overlay2', 15, 600);
    const wd = WX.data;
    if (wd) {
      const a = Date.now() - wd.at > 2 * 36e5 ? 0.5 : 1;
      txt(deg(wd.temp), x + 22, y + 516, 'text', 42, 700, 'left', a); font(42, 700); const tw = ctx.measureText(deg(wd.temp)).width;
      txt('C', x + 26 + tw, y + 516, 'overlay2', 20, 600, 'left', a);
      txt(cut(wd.desc, 26), x + 150, y + 496, 'subtext1', 17, 400, 'left', a);
      txt(`gefühlt ${deg(wd.feels)} · ${Math.round(wd.hum)} % · Wolken ${Math.round(wd.cloud ?? 0)} %`, x + 150, y + 520, 'subtext0', 14, 400, 'left', a);
      const at = new Date(wd.at);
      txt(`Wind ${Math.round(wd.wind)} km/h ${DIR8[Math.round(wd.dir / 45) % 8]} · Sicht ${de(wd.vis ?? 10, 0)} km · ${pad(at.getHours())}:${pad(at.getMinutes())} ${wd.src}`, x + 22, y + 550, 'overlay0', 13, 400, 'left', a);
    } else txt(WX.busy ? 'wird geladen …' : 'keine Verbindung', x + 22, y + 506, 'overlay1', 16);
    rule(x + 22, y + 572, w - 44);
    // trams and steamers
    const st = state.steamers;
    txt('STRASSENBAHN', x + 22, y + 604, 'overlay2', 15, 600);
    txt(`${state.trams} Züge auf ${state.tramKm} km Gleis`, x + w - 22, y + 604, 'subtext0', 15, 400, 'right');
    txt('RADDAMPFER', x + 22, y + 632, 'overlay2', 15, 600);
    txt(!st ? '' : st.running ? '5 unterwegs auf der Elbe' : st.season ? 'liegen an · Fahrten 9–19 Uhr' : 'Winterpause am Terrassenufer', x + w - 22, y + 632, 'subtext0', 15, 400, 'right');
    txt('STRIEZELMARKT', x + 22, y + 660, 'overlay2', 15, 600);
    txt(state.market && state.market.on ? 'geöffnet' : 'außerhalb der Adventszeit', x + w - 22, y + 660, state.market && state.market.on ? 'green' : 'subtext0', 15, 400, 'right');
    txt(`TAKT ${pad(state.index + 1)}/${SECTIONS.length} · ${de(state.dur - state.ft, 0)} s`, x + 22, y + 700, 'overlay0', 13);
  }

  // ------------------------------------------------------------------------------------------ the gauge, 24 hours
  function drawGauge() {
    const w = 560, h = 350, x = W - 70 - w, y = 1440 - 52 - h, pts = PEGEL.pts;
    panel(x, y, w, h, 'ELBE // LETZTE 24 STUNDEN');
    const gx = x + 70, gy = y + 80, gw = w - 100, gh = 190;
    if (pts.length < 2) { txt(PEGEL.src === 'keine Verbindung' ? 'Pegel nicht erreichbar' : 'wird geladen …', x + 22, y + 120, 'overlay1', 16); return; }
    const t1 = pts[pts.length - 1][0], t0 = t1 - 864e5;
    let lo = Math.min(...pts.map((p) => p[1]), MW), hi = Math.max(...pts.map((p) => p[1]), MW);
    const padv = Math.max(10, (hi - lo) * 0.25); lo = Math.floor((lo - padv) / 10) * 10; hi = Math.ceil((hi + padv) / 10) * 10;
    const X = (t) => gx + (t - t0) / 864e5 * gw, Y = (v) => gy + gh - (v - lo) / (hi - lo) * gh;
    for (let k = 0; k <= 4; k++) { const vv = lo + (hi - lo) * k / 4, yy = Y(vv); ctx.fillStyle = rgba('overlay0', 0.25); ctx.fillRect(gx, yy, gw, 1); txt(de(vv), gx - 10, yy + 5, 'overlay1', 12, 400, 'right'); }
    ctx.setLineDash([6, 6]); ctx.strokeStyle = rgba('lavender', 0.5); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(gx, Y(MW)); ctx.lineTo(gx + gw, Y(MW)); ctx.stroke(); ctx.setLineDash([]);
    txt('MITTEL', gx + gw - 4, Y(MW) - 6, 'lavender', 11, 600, 'right', 0.7);
    ctx.beginPath(); pts.forEach(([t, vv], i) => (i ? ctx.lineTo(X(t), Y(vv)) : ctx.moveTo(X(t), Y(vv))));
    ctx.lineTo(X(t1), gy + gh); ctx.lineTo(X(pts[0][0]), gy + gh); ctx.closePath(); ctx.fillStyle = rgba('blue', 0.18); ctx.fill();
    ctx.beginPath(); pts.forEach(([t, vv], i) => (i ? ctx.lineTo(X(t), Y(vv)) : ctx.moveTo(X(t), Y(vv)))); ctx.strokeStyle = rgba('sky', 0.95); ctx.lineWidth = 2.2; ctx.stroke();
    ctx.fillStyle = rgba('peach', 1); ctx.beginPath(); ctx.arc(X(t1), Y(pts[pts.length - 1][1]), 5, 0, 7); ctx.fill();
    for (let k = 0; k <= 4; k++) { const tt = t0 + 864e5 * k / 4; txt(DD_HM.format(new Date(tt)), X(tt), gy + gh + 22, 'overlay1', 12, 400, k === 0 ? 'left' : k === 4 ? 'right' : 'center'); }
    txt('cm · Pegel Dresden, Augustusbrücke · alle 15 min · PEGELONLINE', x + 22, y + h - 22, 'overlay0', 12, 600);
  }

  const CHRON = [[1206, 'erste Erwähnung'], [1485, 'Residenz der Albertiner'], [1694, 'August der Starke'], [1743, 'Frauenkirche fertig'],
    [1945, 'Zerstörung · 13./14. Februar'], [1985, 'Semperoper wieder eröffnet'], [2005, 'Frauenkirche geweiht'], [2009, 'Welterbe aberkannt']];
  function drawChronicle(t) {
    const x = 70, y = 1110, w = 600, h = 278;
    panel(x, y, w, h, 'CHRONIK');
    const cyc = (t % 24) / 24;
    CHRON.forEach(([yr, label], i) => {
      const on = i / 9 <= cyc, yy = y + 80 + i * 25;
      ctx.fillStyle = rgba(on ? 'peach' : 'surface2', 1); ctx.beginPath(); ctx.arc(x + 30, yy - 5, on ? 5 : 4, 0, 7); ctx.fill();
      if (i < CHRON.length - 1) { ctx.fillStyle = rgba('overlay0', 0.5); ctx.fillRect(x + 29, yy + 1, 2, 18); }
      txt(String(yr), x + 48, yy, on ? 'peach' : 'overlay1', 15, 600);
      txt(label, x + 110, yy, on ? 'subtext1' : 'overlay0', 15);
    });
  }
  function drawFrame(t) {
    brackets(24, 22, W - 24, 1418, 'lavender', 0.3, 60);
    txt('● LIVE', 720, 52, Math.floor(t) % 2 ? 'teal' : 'overlay0', 14, 600);
    txt('MODELL: DRESDEN · ELBPEGEL, SEMPEROPER, WETTER, STRASSENBAHN UND DAMPFER IN ECHTZEIT', 810, 52, 'overlay1', 14, 600);
    txt('KARTE © OPENSTREETMAP-MITWIRKENDE · PEGEL: WSV / PEGELONLINE · SPIELPLAN: SEMPEROPER.DE', W / 2, 1412, 'overlay0', 12, 600, 'center', 0.8);
  }

  return function hud(t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    if (!state.sun) return;
    ctx.setTransform(S, 0, 0, S, 0, 0);
    const sec = state.section;
    drawFocus(sec, state.ft);
    drawTags(sec);
    drawFacts(); drawLive(t); drawChronicle(t); drawGauge();
    drawCard(sec, state.ft, state.index);
    drawFrame(t);
  };
}
