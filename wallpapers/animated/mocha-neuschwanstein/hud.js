/* Mocha Neuschwanstein – cyber HUD over the exploded view
 * Draws on its own canvas above the engine: the moving parts (cut out by build.py), a grid on the backdrop,
 * a scan beam, tags and a detail card for every section, a fact panel, live data and a building chronicle.
 * The weather at the castle comes from wttr.in (Open-Meteo when wttr.in fails), refreshed every 15 minutes.
 * Everything that depends on the time reads the system clock while drawing (now()); ?t=ISO and ?speed=n set a
 * test clock. #view=x,y,w,h zooms like the engine does.
 */
(() => {
  const S = window.SCENE, IW = 2560, IH = 1440;
  const P = { rosewater: '#f5e0dc', flamingo: '#f2cdcd', pink: '#f5c2e7', mauve: '#cba6f7', red: '#f38ba8', maroon: '#eba0ac',
    peach: '#fab387', yellow: '#f9e2af', green: '#a6e3a1', teal: '#94e2d5', sky: '#89dceb', sapphire: '#74c7ec', blue: '#89b4fa',
    lavender: '#b4befe', text: '#cdd6f4', subtext1: '#bac2de', subtext0: '#a6adc8', overlay2: '#9399b2', overlay1: '#7f849c',
    overlay0: '#6c7086', surface2: '#585b70', surface1: '#45475a', surface0: '#313244', base: '#1e1e2e', mantle: '#181825', crust: '#11111b' };
  const rgba = (c, a) => { const h = (P[c] || c).slice(1); return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`; };
  const FONT = '"Cascadia Mono","Cascadia Code",Consolas,monospace';
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = v => { v = clamp(v); return v * v * (3 - 2 * v); };

  // ---------------------------------------------------------------------------------------------- clock
  const qs = new URLSearchParams(location.search);
  const SPEED = +(qs.get('speed') || 1), T0 = qs.has('t') ? Date.parse(qs.get('t')) : Date.now(), R0 = performance.now();
  const TEST = qs.has('t') || SPEED != 1;
  const now = () => TEST ? T0 + (performance.now() - R0) * SPEED : Date.now();
  const F0 = +(qs.get('focus') || 0);   // test: start with that section in focus
  const LAT = 47.5576, LON = 10.7498;   // Schloss Neuschwanstein

  // ---------------------------------------------------------------------------------------------- canvas
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block;pointer-events:none';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  let sc = 1, ox = 0, oy = 0;
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr);
    const m = /view=([\d.]+),([\d.]+),([\d.]+),([\d.]+)/.exec(location.hash);
    const [vx, vy, vw, vh] = m ? m.slice(1).map(Number) : [0, 0, IW, IH];
    sc = Math.max(cv.width / vw, cv.height / vh);
    ox = (cv.width - vw * sc) / 2 - vx * sc; oy = (cv.height - vh * sc) / 2 - vy * sc;
  }
  addEventListener('resize', resize); addEventListener('hashchange', resize); resize();

  const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  const tint = (img, color) => {   // a white-alpha mask in one colour
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-in';
    g.fillStyle = P[color] || color; g.fillRect(0, 0, c.width, c.height); return c;
  };

  // ---------------------------------------------------------------------------------------------- sections
  // part: the cut-out piece it belongs to; a: anchor on it; tag: where its short label sits ([x, y, align]);
  // box: the region the brackets frame (default: the part's own box)
  const SEC = [
    { id: 'torbau', part: 'torbau', name: 'TORBAU', a: [455, 930], tag: [70, 742, 'left'],
      text: 'Erster fertiger Bauteil. Ludwig II. wohnte hier, bis der Palas bezugsfertig war.',
      data: [['FERTIG', '1873'], ['MATERIAL', 'Backstein, Kalkstein']] },
    { id: 'fels', part: 'fels', name: 'SCHLOSSFELS', a: [1150, 1290], tag: [2128, 1292, 'left'],
      text: 'Bauplatz der Burgruinen Vorder- und Hinterhohenschwangau. Für den Bau um rund 8 m abgesprengt.',
      data: [['LAGE', 'über der Pöllatschlucht'], ['HÖFE', 'unterer und oberer Hof']] },
    { id: 'bergfried', part: 'fels', name: 'BERGFRIED-FUNDAMENT', a: [1480, 1058], tag: [1620, 1150, 'left'], box: [1345, 990, 1615, 1115],
      text: 'Geplant war ein 90 m hoher Bergfried mit Schlosskapelle. Gebaut wurde nur das Fundament im oberen Hof.',
      data: [['PLAN', '90 m'], ['STATUS', 'nie errichtet']] },
    { id: 'palas', part: 'palas', name: 'PALAS', a: [1290, 800], tag: [655, 478, 'left'], box: [745, 500, 1615, 992],
      text: 'Hauptbau mit den Wohn- und Prunkräumen des Königs. Von über 200 geplanten Räumen wurden nur rund 15 ausgestattet.',
      data: [['RICHTFEST', '1880'], ['BEWOHNBAR', '1884']] },
    { id: 'thronsaal', part: 'palas', name: 'THRONSAAL', a: [880, 730], tag: [752, 748, 'right'], box: [770, 570, 990, 960],
      text: 'Zwei Geschosse hoch, nach dem Vorbild byzantinischer Kirchen. Die Kuppel ruht auf Stahl. Der Thron wurde nie aufgestellt.',
      data: [['LAGE', 'Westflügel, 3.–4. OG'], ['THRON', 'fehlt bis heute']] },
    { id: 'saengersaal', part: 'palas', name: 'SÄNGERSAAL', a: [1180, 590], tag: [1030, 478, 'left'], box: [990, 535, 1480, 645],
      text: 'Größter Raum des Schlosses, im obersten Geschoss. Vorbild: der Festsaal der Wartburg. Bilder zur Parzival-Sage.',
      data: [['LAGE', 'Palas, 4. OG'], ['THEMA', 'Parzival, Gral']] },
    { id: 'dach', part: 'dach', name: 'DACHWERK', a: [1240, 300], tag: [1660, 118, 'left'],
      text: 'Steile Schieferdächer, Spitzhelme und Ziertürmchen formen die Märchen-Silhouette, die die Welt kennt.',
      data: [['DECKUNG', 'Schiefer'], ['STIL', 'Neuromanik, Neugotik']] },
    { id: 'nordturm', part: 'palas', name: 'TREPPENTURM', a: [1700, 650], tag: [1812, 560, 'left'], box: [1622, 350, 1788, 958],
      text: 'Der nördliche Treppenturm überragt mit rund 65 m den Palas und erschließt seine Geschosse.',
      data: [['HÖHE', '≈ 65 m'], ['FORM', 'Rundturm']] },
    { id: 'ritterhaus', part: 'ritterhaus', name: 'RITTERHAUS', a: [1960, 860], tag: [1830, 650, 'left'],
      text: 'Verbindungsbau am oberen Hof, für Wirtschafts- und Dienerräume gedacht. Erst nach Ludwigs Tod fertig.',
      data: [['LAGE', 'Nordseite oberer Hof'], ['FERTIG', 'nach 1886']] },
    { id: 'viereckturm', part: 'viereckturm', name: 'VIERECKTURM', a: [2188, 640], tag: [2292, 545, 'left'],
      text: 'Quadratischer Turm am oberen Hof. Wie Ritterhaus und Kemenate erst nach Ludwigs Tod vollendet.',
      data: [['FORM', 'quadratisch'], ['FERTIG', 'nach 1886']] },
    { id: 'kemenate', part: 'kemenate', name: 'KEMENATE', a: [2370, 865], tag: [2292, 1032, 'left'],
      text: 'Das Frauengemach der mittelalterlichen Burg – hier wohnte nie eine Frau. Vollendet 1892, vereinfacht.',
      data: [['FERTIG', '1892'], ['AUSFÜHRUNG', 'vereinfacht']] },
  ];
  const FOCUS = 10;      // seconds each section stays in focus
  const BREATH = 26;     // seconds for the view to drift apart and back together
  const SPREAD = 16;     // how far the moving parts drift (image px)

  const parts = {};
  for (const p of S.parts) parts[p.name] = Object.assign({ dx: 0, dy: 0 }, p);
  let grid = null, ready = false;

  Promise.all([load('void.png'), ...S.parts.map(p => Promise.all([p.drift ? load(`parts/${p.name}.png`) : null, load(`parts/${p.name}_edge.png`)]))])
    .then(([voidImg, ...imgs]) => {
      S.parts.forEach((p, i) => {
        const q = parts[p.name]; q.img = imgs[i][0];
        if (imgs[i][1]) { q.edge = tint(imgs[i][1], 'lavender'); q.scan = tint(imgs[i][1], 'teal'); }
      });
      grid = makeGrid(voidImg);
      ready = true;
    });

  function makeGrid(voidImg) {   // a faint drafting grid, only on the empty backdrop
    const c = document.createElement('canvas'); c.width = IW; c.height = IH;
    const g = c.getContext('2d');
    for (let x = 0; x <= IW; x += 40) { g.fillStyle = rgba('lavender', x % 200 ? 0.035 : 0.075); g.fillRect(x, 0, 1.4, IH); }
    for (let y = 0; y <= IH; y += 40) { g.fillStyle = rgba('lavender', y % 200 ? 0.035 : 0.075); g.fillRect(0, y, IW, 1.4); }
    g.fillStyle = rgba('lavender', 0.22);
    for (let x = 200; x < IW; x += 200) for (let y = 200; y < IH; y += 200) { g.fillRect(x - 6, y - 0.7, 12, 1.4); g.fillRect(x - 0.7, y - 6, 1.4, 12); }
    if (voidImg) { g.globalCompositeOperation = 'destination-in'; g.drawImage(voidImg, 0, 0); }
    return c;
  }

  // ---------------------------------------------------------------------------------------------- text helpers
  function font(px, weight = 400) { ctx.font = `${weight} ${px}px ${FONT}`; }
  function txt(s, x, y, color, px = 18, weight = 400, align = 'left', a = 1) {
    font(px, weight); ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = rgba(color, a); ctx.fillText(s, x, y);
    return ctx.measureText(s).width;
  }
  function wrap(s, px, maxW) {
    font(px); const out = []; let line = '';
    for (const w of s.split(' ')) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
    }
    if (line) out.push(line); return out;
  }
  const de = n => Math.round(n).toLocaleString('de-DE');
  const pad = n => String(n).padStart(2, '0');

  function panel(x, y, w, h, title, a = 1) {   // a frame with cut corners and a title tab
    const k = 14;
    ctx.beginPath();
    ctx.moveTo(x + k, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - k); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + k); ctx.closePath();
    ctx.fillStyle = rgba('crust', 0.62 * a); ctx.fill();
    ctx.strokeStyle = rgba('lavender', 0.28 * a); ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = rgba('lavender', 0.85 * a);
    ctx.fillRect(x + k, y - 1.5, 60, 3); ctx.fillRect(x + w - 3, y + h - k - 40, 3, 40);
    if (title) {
      txt(title, x + 22, y + 34, 'lavender', 17, 600, 'left', 0.9 * a);
      ctx.fillStyle = rgba('lavender', 0.18 * a); ctx.fillRect(x + 22, y + 46, w - 44, 1.2);
    }
  }
  function brackets(x0, y0, x1, y1, color, a, len = 26) {
    ctx.strokeStyle = rgba(color, a); ctx.lineWidth = 2.5; ctx.beginPath();
    for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      ctx.moveTo(x, y + sy * len); ctx.lineTo(x, y); ctx.lineTo(x + sx * len, y);
    }
    ctx.stroke();
  }

  // ---------------------------------------------------------------------------------------------- sun and opening hours
  const rad = Math.PI / 180;
  function sun(ms) {   // altitude and azimuth (degrees, azimuth from north) over the castle
    const d = ms / 864e5 - 10957.5;
    const g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad, e = (23.439 - 0.00000036 * d) * rad;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
    const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
    const H = (gmst * 15 + LON) * rad - ra, la = LAT * rad;
    const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H));
    const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H));
    return { alt: alt / rad, az: ((az / rad) + 360) % 360 };
  }
  const BER = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
  function berlin(ms) {
    const o = {}; for (const p of BER.formatToParts(new Date(ms))) o[p.type] = +p.value;
    return { y: o.year, mo: o.month, d: o.day, h: o.hour + o.minute / 60 + o.second / 3600 };
  }
  function hours(b) {   // opening hours of the castle on that (Berlin) day, or null when closed all day
    const md = b.mo * 100 + b.d;
    if (md === 101 || md === 1224 || md === 1225 || md === 1231) return null;
    return (md >= 401 && md <= 1015) ? [9, 18] : [10, 16];
  }
  const MONTH_W = [0.45, 0.5, 0.6, 0.9, 1.1, 1.3, 1.5, 1.6, 1.3, 1.0, 0.5, 0.55];   // rough season curve
  const W_MEAN = MONTH_W.reduce((s, v) => s + v) / 12;
  function visitors(ms) {   // an estimate from about 1.1 million visitors a year, spread over the season and the day
    const b = berlin(ms), h = hours(b);
    if (!h) return { n: 0, day: 0, h, b };
    const day = 1.1e6 / 365 * MONTH_W[b.mo - 1] / W_MEAN;
    const f = clamp((b.h - h[0]) / (h[1] - h[0]));
    return { n: day * (f * f * (3 - 2 * f)), day, h, b };
  }
  let arc = null, arcDay = -1;
  function sunArc(ms) {   // today's path of the sun (altitude over the day), refreshed when the day changes
    const b = berlin(ms), key = b.y * 1e4 + b.mo * 100 + b.d;
    if (key !== arcDay) {
      const mid = ms - b.h * 36e5;
      arc = []; for (let i = 0; i <= 96; i++) arc.push(sun(mid + i * 15 * 6e4).alt);
      arcDay = key;
    }
    return { arc, f: b.h / 24 };
  }

  // ---------------------------------------------------------------------------------------------- drawing
  const DAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const T_GRUND = Date.UTC(1869, 8, 5);
  let last = 0, lastT = 0;

  function frame(tp) {
    requestAnimationFrame(frame);
    if (tp - last < 1000 / 30) return;
    last = tp;
    const t = tp / 1000, ms = now(), dt = Math.min(0.1, (tp - (lastT || tp)) / 1000); lastT = tp;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    if (!ready) return;
    ctx.setTransform(sc, 0, 0, sc, ox, oy);

    // the view breathes: the loose parts drift apart along their axes and back
    const br = ease((1 - Math.cos(2 * Math.PI * t / BREATH)) / 2);
    for (const k in parts) { const p = parts[k]; if (p.drift) { p.dx = p.drift[0] * SPREAD * br; p.dy = p.drift[1] * SPREAD * br; } }

    ctx.drawImage(grid, 0, 0);
    drawScanBeam(t);
    for (const k in parts) { const p = parts[k]; if (p.img) ctx.drawImage(p.img, p.x + p.dx, p.y + p.dy); }
    drawScanEdges(t);
    drawWeather(t, dt);

    const n = Math.floor(t / FOCUS), ft = t - n * FOCUS, i = (n + F0) % SEC.length, cur = SEC[i];
    drawFocus(cur, ft, i);
    for (const s of SEC) drawTag(s, s === cur, br);
    drawFacts(t);
    drawLive(t, ms);
    drawChronicle(t, ms);
    drawRadar(t, cur);
    drawCard(cur, ft, i);
    drawFrame(t);
  }

  function drawScanBeam(t) {   // a slow vertical scan sweeping left to right
    const per = 16, x = -300 + ((t % per) / per) * (IW + 600);
    const g = ctx.createLinearGradient(x - 260, 0, x, 0);
    g.addColorStop(0, rgba('teal', 0)); g.addColorStop(1, rgba('teal', 0.07));
    ctx.fillStyle = g; ctx.fillRect(x - 260, 0, 260, IH);
    ctx.fillStyle = rgba('teal', 0.35); ctx.fillRect(x - 1, 0, 2, IH);
    for (let y = 0; y < IH; y += 120) { ctx.fillStyle = rgba('teal', 0.5); ctx.fillRect(x - 6, y + ((t * 40) % 120), 12, 1.5); }
  }
  function drawScanEdges(t) {   // where the beam passes, the parts' edges light up
    const per = 16, x = -300 + ((t % per) / per) * (IW + 600);
    ctx.save(); ctx.beginPath(); ctx.rect(x - 140, 0, 150, IH); ctx.clip();
    ctx.globalAlpha = 0.85;
    for (const k in parts) { const p = parts[k]; if (p.scan) ctx.drawImage(p.scan, p.x + p.dx, p.y + p.dy); }
    ctx.restore();
  }
  const secBox = s => { const p = parts[s.part]; const b = s.box || [p.x, p.y, p.x + p.w, p.y + p.h]; return [b[0] + p.dx, b[1] + p.dy, b[2] + p.dx, b[3] + p.dy]; };
  const anchor = s => { const p = parts[s.part]; return [s.a[0] + p.dx, s.a[1] + p.dy]; };

  function drawFocus(s, ft, i) {
    const p = parts[s.part], fade = ease(ft / 0.6) * (1 - ease((ft - (FOCUS - 0.6)) / 0.6));
    const [x0, y0, x1, y1] = secBox(s);
    // the part's outline glows, clipped to the section when it is only one part of a building
    if (p.edge) {
      ctx.save();
      if (s.box) { ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip(); }
      ctx.globalAlpha = fade * (0.55 + 0.25 * Math.sin(ft * 3));
      ctx.shadowColor = P.lavender; ctx.shadowBlur = 14;
      ctx.drawImage(p.edge, p.x + p.dx, p.y + p.dy);
      ctx.restore();
    }
    const grow = 1 - ease(ft / 0.7), m = 14 + 40 * grow;
    brackets(x0 - m, y0 - m, x1 + m, y1 + m, 'mauve', 0.9 * fade);
    // corner readout
    txt(`${Math.round(x1 - x0)}×${Math.round(y1 - y0)} px`, x1 + m, y1 + m + 22, 'overlay2', 14, 400, 'right', 0.8 * fade);
    // the leader line from the section to the detail card
    const [ax, ay] = anchor(s), cx = CARD.x + CARD.w, cy = CARD.y + 60;
    const draw = ease((ft - 0.3) / 0.8);
    const ex = cx + 60, pts = [[ax, ay], [ex, cy], [cx, cy]];
    const len = [Math.hypot(ex - ax, cy - ay), ex - cx];
    let left = draw * (len[0] + len[1]);
    ctx.strokeStyle = rgba('mauve', 0.85 * fade); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(ax, ay);
    for (let k = 0; k < 2 && left > 0; k++) {
      const f = Math.min(1, left / len[k]); left -= len[k];
      ctx.lineTo(pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f);
    }
    ctx.stroke();
    // a pulse on the anchor
    const pr = 8 + 18 * ((ft * 0.8) % 1);
    ctx.strokeStyle = rgba('mauve', fade * (1 - (ft * 0.8) % 1)); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ax, ay, pr, 0, 7); ctx.stroke();
    ctx.fillStyle = rgba('mauve', fade); ctx.beginPath(); ctx.arc(ax, ay, 5, 0, 7); ctx.fill();
  }

  function drawTag(s, focus, br) {   // every section keeps a small label with a leader to its anchor
    const [ax, ay] = anchor(s), [tx, ty, al] = s.tag;
    const name = s.name, idx = pad(SEC.indexOf(s) + 1);
    font(17, 600); const w = ctx.measureText(idx + '  ' + name).width + 20;
    const bx = al === 'right' ? tx - w : tx, by = ty - 22;
    const ex = al === 'right' ? bx + w : bx, ey = ty - 7;
    const c = focus ? 'mauve' : 'teal', a = focus ? 1 : 0.75;
    ctx.strokeStyle = rgba(c, 0.45 * a); ctx.lineWidth = 1.3; ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ex, ey); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = rgba(c, 0.9 * a); ctx.fillRect(ax - 3.5, ay - 3.5, 7, 7);
    ctx.fillStyle = rgba('crust', 0.72); ctx.fillRect(bx, by, w, 30);
    ctx.fillStyle = rgba(c, 0.9 * a); ctx.fillRect(al === 'right' ? bx + w - 3 : bx, by, 3, 30);
    txt(idx, bx + 10, ty, 'overlay2', 17, 600, 'left', a);
    txt(name, bx + 10 + ctx.measureText(idx + '  ').width, ty, focus ? 'mauve' : 'text', 17, 600, 'left', a);
  }

  const CARD = { x: 70, y: 418, w: 560, h: 300 };
  function drawCard(s, ft, i) {
    const a = ease(ft / 0.4) * (1 - ease((ft - (FOCUS - 0.5)) / 0.5));
    const { x, y, w, h } = CARD;
    panel(x, y, w, h, `ABSCHNITT ${pad(i + 1)} / ${SEC.length}`, a);
    const typed = Math.floor(clamp(ft - 0.9, 0, 99) * 55);
    const nm = s.name.slice(0, Math.min(s.name.length, Math.floor(clamp(ft - 0.5, 0, 99) * 30)));
    txt(nm, x + 22, y + 96, 'mauve', 34, 700, 'left', a);
    const lines = wrap(s.text, 19, w - 44);
    let used = 0;
    lines.forEach((ln, k) => {
      const show = ln.slice(0, clamp(typed - used, 0, ln.length)); used += ln.length;
      txt(show, x + 22, y + 136 + k * 27, 'subtext1', 19, 400, 'left', a);
      if (show.length < ln.length && show.length > 0 && Math.floor(ft * 4) % 2) { font(19); ctx.fillStyle = rgba('teal', a); ctx.fillRect(x + 24 + ctx.measureText(show).width, y + 120 + k * 27, 10, 20); }
    });
    const dy = y + 136 + lines.length * 27 + 22, da = a * ease((typed - used) / 30);
    s.data.forEach(([k, v], j) => {
      txt(k, x + 22, dy + j * 28, 'overlay2', 16, 600, 'left', da);
      txt(v, x + w - 22, dy + j * 28, 'teal', 18, 600, 'right', da);
      ctx.fillStyle = rgba('overlay0', 0.35 * da); ctx.fillRect(x + 22, dy + j * 28 + 8, w - 44, 1);
    });
  }

  function drawFacts(t) {   // top left: the object file
    const x = 70, y = 52, w = 560, h = 350;
    panel(x, y, w, h, null);
    txt('NEUSCHWANSTEIN', x + 22, y + 54, 'text', 40, 700);
    txt('OBJEKTANALYSE // EXPLOSIONSANSICHT', x + 22, y + 84, 'lavender', 16, 600, 'left', 0.85);
    txt('47°33′27″N  10°44′59″E  · SCHWANGAU, BAYERN', x + 22, y + 110, 'overlay2', 15);
    const rows = [['BAUHERR', 'Ludwig II. von Bayern'], ['GRUNDSTEIN', '05.09.1869'], ['ARCHITEKT', 'Eduard Riedel u. a.'],
      ['ENTWÜRFE', 'Christian Jank, Bühnenmaler'], ['RÄUME', '≈ 15 von 200+ fertig']];
    rows.forEach(([k, v], i) => {
      const yy = y + 148 + i * 26;
      txt(k, x + 22, yy, 'overlay2', 15, 600); txt(v, x + w - 22, yy, 'text', 17, 400, 'right');
    });
    // the cost overrun: plan and actual cost as bars that fill up again and again
    const f = ease(((t % 12) / 12) * 2.2), plan = 3.2 / 6.2, bw = w - 44;
    const yb = y + 280;
    txt('KOSTEN PLAN', x + 22, yb, 'overlay2', 15, 600); txt('3,2 Mio. Mark', x + w - 22, yb, 'teal', 17, 600, 'right');
    ctx.fillStyle = rgba('surface1', 0.8); ctx.fillRect(x + 22, yb + 8, bw, 6); ctx.fillRect(x + 22, yb + 52, bw, 6);
    ctx.fillStyle = rgba('teal', 0.9); ctx.fillRect(x + 22, yb + 8, bw * plan * f, 6);
    txt('KOSTEN IST', x + 22, yb + 44, 'overlay2', 15, 600); txt('über 6 Mio. Mark', x + w - 22, yb + 44, 'peach', 17, 600, 'right');
    ctx.fillStyle = rgba('peach', 0.9); ctx.fillRect(x + 22, yb + 52, bw * plan * f, 6);
    ctx.fillStyle = rgba('red', 0.95); ctx.fillRect(x + 22 + bw * plan, yb + 52, bw * (1 - plan) * clamp(f * 2 - 1), 6);
  }

  // ---------------------------------------------------------------------------------------------- weather
  // wttr.in first; when it is busy or down, Open-Meteo. Both allow requests from any page (CORS) and need no key.
  // Reloaded when older than 15 minutes (a minute timer, so it also catches up after the PC slept).
  let WX = null, wxBusy = false;
  const WWO_SNOW = [179, 227, 230, 323, 326, 329, 332, 335, 338, 368, 371];
  const WWO_SLEET = [182, 185, 281, 284, 311, 314, 317, 320, 350, 362, 365, 374, 377];
  const wwoKind = c => c === 113 ? 'clear' : c === 116 ? 'partly' : (c === 119 || c === 122) ? 'cloud' : [143, 248, 260].includes(c) ? 'fog'
    : [200, 386, 389, 392, 395].includes(c) ? 'thunder' : WWO_SNOW.includes(c) ? 'snow' : WWO_SLEET.includes(c) ? 'sleet' : 'rain';
  const WMO = { 0: ['clear', 'Klar'], 1: ['partly', 'Überwiegend klar'], 2: ['partly', 'Teils bewölkt'], 3: ['cloud', 'Bedeckt'],
    45: ['fog', 'Nebel'], 48: ['fog', 'Raureifnebel'], 51: ['rain', 'Leichter Niesel'], 53: ['rain', 'Nieselregen'], 55: ['rain', 'Starker Niesel'],
    56: ['sleet', 'Gefrierender Niesel'], 57: ['sleet', 'Gefrierender Niesel'], 61: ['rain', 'Leichter Regen'], 63: ['rain', 'Regen'],
    65: ['rain', 'Starker Regen'], 66: ['sleet', 'Gefrierender Regen'], 67: ['sleet', 'Gefrierender Regen'], 71: ['snow', 'Leichter Schneefall'],
    73: ['snow', 'Schneefall'], 75: ['snow', 'Starker Schneefall'], 77: ['snow', 'Schneegriesel'], 80: ['rain', 'Regenschauer'],
    81: ['rain', 'Regenschauer'], 82: ['rain', 'Heftige Schauer'], 85: ['snow', 'Schneeschauer'], 86: ['snow', 'Schneeschauer'],
    95: ['thunder', 'Gewitter'], 96: ['thunder', 'Gewitter, Hagel'], 99: ['thunder', 'Gewitter, Hagel'] };
  const get = url => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) }).then(r => r.ok ? r.json() : Promise.reject(r.status));
  async function wttr() {
    const c = (await get(`https://wttr.in/${LAT},${LON}?format=j1&lang=de`)).current_condition[0];
    return { temp: +c.temp_C, feels: +c.FeelsLikeC, kind: wwoKind(+c.weatherCode), hum: +c.humidity, wind: +c.windspeedKmph, dir: +c.winddirDegree,
      desc: (c.lang_de && c.lang_de[0] && c.lang_de[0].value) || c.weatherDesc[0].value, src: 'wttr.in' };
  }
  async function meteo() {
    const c = (await get(`https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m&timezone=Europe%2FBerlin`)).current;
    const [kind, desc] = WMO[c.weather_code] || ['cloud', '–'];
    return { temp: c.temperature_2m, feels: c.apparent_temperature, kind, desc, hum: c.relative_humidity_2m, wind: c.wind_speed_10m, dir: c.wind_direction_10m, src: 'open-meteo' };
  }
  async function loadWeather() {
    if (wxBusy) return; wxBusy = true;
    for (const f of [wttr, meteo]) {
      try { const w = await f(); if (isFinite(w.temp)) { w.at = Date.now(); WX = w; break; } } catch (e) { /* try the next source */ }
    }
    wxBusy = false; wxTry = Date.now();
  }
  let wxTry = 0;
  setInterval(() => { const age = Date.now() - (WX ? WX.at : 0); if (age > 15 * 6e4 && Date.now() - wxTry > 3 * 6e4) loadWeather(); }, 6e4);
  loadWeather();

  function cloud(cx, cy, a) {
    ctx.fillStyle = rgba('subtext0', 0.9 * a); ctx.beginPath();
    ctx.arc(cx - 9, cy + 2, 8, 0, 7); ctx.arc(cx + 1, cy - 4, 11, 0, 7); ctx.arc(cx + 11, cy + 3, 7.5, 0, 7);
    ctx.rect(cx - 9, cy + 2, 20, 8.5); ctx.fill();
  }
  function wxIcon(kind, cx, cy, night, t) {   // a small glyph for the weather
    const sunAt = (x, y, r) => {
      if (night) {   // a crescent moon
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
        ctx.fillStyle = P.lavender; ctx.beginPath(); ctx.rect(x - r, y - r, 2 * r, 2 * r); ctx.arc(x + r * 0.55, y - r * 0.4, r * 0.95, 0, 7); ctx.fill('evenodd'); ctx.restore();
        return;
      }
      ctx.fillStyle = P.yellow; ctx.beginPath(); ctx.arc(x, y, r * 0.6, 0, 7); ctx.fill();
      ctx.strokeStyle = P.yellow; ctx.lineWidth = 2; ctx.beginPath();
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + t * 0.3; ctx.moveTo(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85); ctx.lineTo(x + Math.cos(a) * r * 1.2, y + Math.sin(a) * r * 1.2); }
      ctx.stroke();
    };
    if (kind === 'clear') { sunAt(cx, cy, 16); return; }
    if (kind === 'partly') { sunAt(cx + 8, cy - 8, 11); cloud(cx - 2, cy + 4, 1); return; }
    if (kind === 'fog') { ctx.fillStyle = rgba('subtext0', 0.85); for (let k = 0; k < 4; k++) ctx.fillRect(cx - 18 + (k % 2) * 5, cy - 12 + k * 8, 32, 2.5); return; }
    cloud(cx, cy - 6, 1);
    const ph = (t * 1.5) % 1;
    if (kind === 'rain' || kind === 'sleet') {
      ctx.strokeStyle = P.sapphire; ctx.lineWidth = 2; ctx.beginPath();
      for (let k = -1; k <= 1; k++) { const yy = cy + 8 + ph * 8; ctx.moveTo(cx + k * 8, yy); ctx.lineTo(cx + k * 8 - 3, yy + 6); }
      ctx.stroke();
    }
    if (kind === 'snow' || kind === 'sleet') {
      ctx.fillStyle = P.text;
      for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.arc(cx + k * 8 + 4, cy + 10 + ((ph + k * 0.3 + 1) % 1) * 9, 2.2, 0, 7); ctx.fill(); }
    }
    if (kind === 'thunder') {
      ctx.fillStyle = P.yellow; ctx.beginPath();
      ctx.moveTo(cx + 2, cy + 4); ctx.lineTo(cx - 5, cy + 15); ctx.lineTo(cx, cy + 15); ctx.lineTo(cx - 3, cy + 24); ctx.lineTo(cx + 7, cy + 11); ctx.lineTo(cx + 2, cy + 11); ctx.closePath(); ctx.fill();
    }
  }
  const DIR8 = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  const deg = v => `${Math.round(v) < 0 ? '−' : ''}${Math.abs(Math.round(v))}°`;

  function drawLive(t, ms) {   // top right: live data from the system clock, and the weather at the castle
    const x = 1960, y = 52, w = 530, h = 440;
    panel(x, y, w, h, 'LIVE // SCHWANGAU');
    const d = new Date(ms);
    txt(`${pad(d.getHours())}:${pad(d.getMinutes())}`, x + 22, y + 120, 'text', 64, 700);
    font(64, 700); const cw = ctx.measureText(`${pad(d.getHours())}:${pad(d.getMinutes())}`).width;
    txt(`:${pad(d.getSeconds())}`, x + 26 + cw, y + 120, 'lavender', 30, 600);
    txt(`${DAY[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`, x + w - 22, y + 82, 'subtext0', 18, 400, 'right');
    ctx.fillStyle = rgba('lavender', 0.18); ctx.fillRect(x + 22, y + 142, w - 44, 1.2); ctx.fillRect(x + 22, y + 302, w - 44, 1.2);
    ctx.fillRect(x + 272, y + 154, 1.2, 136);
    const s = sun(ms), night = s.alt < 0;
    // left: the weather
    txt('WETTER', x + 22, y + 170, 'overlay2', 15, 600);
    const real = Date.now();
    if (WX) {
      const old = real - WX.at > 2 * 36e5, a = old ? 0.5 : 1;
      ctx.save(); ctx.globalAlpha = a; wxIcon(WX.kind, x + 46, y + 210, night, t); ctx.restore();
      txt(deg(WX.temp), x + 80, y + 226, 'text', 44, 700, 'left', a);
      font(44, 700); const tw = ctx.measureText(deg(WX.temp)).width;
      txt('C', x + 84 + tw, y + 226, 'overlay2', 20, 600, 'left', a);
      const desc = WX.kind === 'clear' && night ? 'Klar' : WX.desc;
      txt(desc.length > 24 ? desc.slice(0, 23) + '…' : desc, x + 22, y + 254, 'subtext1', 16, 400, 'left', a);
      txt(`gefühlt ${deg(WX.feels)} · ${Math.round(WX.hum)} % Feuchte`, x + 22, y + 276, 'subtext0', 14, 400, 'left', a);
      const at = new Date(WX.at);
      txt(`Wind ${Math.round(WX.wind)} km/h ${DIR8[Math.round(WX.dir / 45) % 8]} · ${pad(at.getHours())}:${pad(at.getMinutes())} ${WX.src}`, x + 22, y + 296, 'overlay0', 12, 400, 'left', a);
    } else {
      txt(wxBusy ? 'wird geladen …' : 'keine Verbindung', x + 22, y + 214, 'overlay1', 16, 400);
    }
    // right: the sun over the castle, today's arc with now marked on it
    const { arc, f } = sunArc(ms);
    const gx = x + 290, gy = y + 172, gw = w - 312, gh = 64, mx = 65;
    txt('SONNE', gx, y + 170, 'overlay2', 15, 600);
    ctx.strokeStyle = rgba('overlay0', 0.5); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(gx, gy + gh / 2 + 10); ctx.lineTo(gx + gw, gy + gh / 2 + 10); ctx.stroke();
    ctx.strokeStyle = rgba('yellow', 0.6); ctx.lineWidth = 1.6; ctx.beginPath();
    arc.forEach((v, i) => { const px = gx + gw * i / 96, py = gy + 10 + gh / 2 - v / mx * gh / 2; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke();
    const sx = gx + gw * f, sy = gy + 10 + gh / 2 - s.alt / mx * gh / 2;
    ctx.fillStyle = s.alt > 0 ? P.yellow : P.overlay1; ctx.beginPath(); ctx.arc(sx, sy, 5 + Math.sin(t * 3), 0, 7); ctx.fill();
    txt(`HÖHE ${s.alt.toFixed(1).replace('.', ',')}°`, gx, y + 276, s.alt > 0 ? 'yellow' : 'overlay1', 17, 600);
    txt(`AZIMUT ${s.az.toFixed(0)}°`, x + w - 22, y + 276, 'subtext0', 15, 400, 'right');
    // opening hours and the visitor estimate
    const v = visitors(ms), b = v.b, hh = v.h;
    const open = hh && b.h >= hh[0] && b.h < hh[1];
    let status, sub;
    if (open) { status = 'GEÖFFNET'; sub = `bis ${hh[1]}:00 Uhr`; }
    else if (hh && b.h < hh[0]) { status = 'GESCHLOSSEN'; sub = `öffnet ${hh[0]}:00 Uhr`; }
    else { status = 'GESCHLOSSEN'; sub = hh ? 'öffnet morgen' : 'heute Ruhetag'; }
    const yy = y + 334;
    ctx.fillStyle = rgba(open ? 'green' : 'red', 0.6 + 0.4 * Math.sin(t * 4)); ctx.beginPath(); ctx.arc(x + 30, yy - 7, 6, 0, 7); ctx.fill();
    txt(status, x + 46, yy, open ? 'green' : 'red', 18, 700);
    txt(sub, x + w - 22, yy, 'subtext0', 16, 400, 'right');
    txt('BESUCHER HEUTE (SCHÄTZUNG)', x + 22, yy + 32, 'overlay2', 15, 600);
    txt(`≈ ${de(v.n)}`, x + w - 22, yy + 34, 'text', 24, 700, 'right');
    const days = Math.floor((ms - T_GRUND) / 864e5);
    txt('TAGE SEIT GRUNDSTEIN', x + 22, yy + 62, 'overlay2', 15, 600);
    txt(de(days), x + w - 22, yy + 63, 'lavender', 20, 700, 'right');
    txt('LUDWIG II. IM SCHLOSS', x + 22, yy + 90, 'overlay2', 15, 600);
    txt('172 Tage', x + w - 22, yy + 90, 'subtext1', 17, 400, 'right');
  }

  const CHRON = [[1869, 'Grundstein'], [1873, 'Torbau fertig'], [1880, 'Richtfest Palas'], [1884, 'Einzug Ludwigs'], [1886, 'Tod · Öffnung', 2], [1892, 'Kemenate fertig']];
  function drawChronicle(t, ms) {   // bottom left: the building years, with a cursor running along them
    const x = 70, y = 1204, w = 560, h = 200;
    panel(x, y, w, h, 'BAUCHRONIK');
    const y0 = 1869, y1 = 1892, lx = x + 40, lw = w - 80, ly = y + 132;
    const X = yr => lx + (yr - y0) / (y1 - y0) * lw;
    ctx.fillStyle = rgba('overlay0', 0.6); ctx.fillRect(lx, ly, lw, 2);
    for (let yr = y0; yr <= y1; yr++) ctx.fillRect(X(yr) - 0.5, ly - (yr % 5 ? 3 : 7), 1, yr % 5 ? 6 : 14);
    const cur = y0 + ((t % 18) / 18) * (y1 - y0 + 2) - 1;
    CHRON.forEach(([yr, label, lvl = 1], i) => {
      const on = cur >= yr, up = i % 2 === 0 || lvl === 2;
      ctx.fillStyle = on ? P.peach : P.surface2; ctx.beginPath(); ctx.arc(X(yr), ly + 1, on ? 5 : 4, 0, 7); ctx.fill();
      txt(String(yr), X(yr), up ? ly - 18 : ly + 30, on ? 'peach' : 'overlay1', 15, 600, 'center');
      txt(label, X(yr), up ? ly - 38 - (lvl - 1) * 20 : ly + 50, on ? 'subtext1' : 'overlay0', 13, 400, 'center');
    });
    const cx = X(clamp(cur, y0, y1));
    ctx.fillStyle = rgba('teal', 0.8); ctx.fillRect(cx - 1, ly - 12, 2, 26);
  }

  function drawRadar(t, cur) {   // bottom right: a radar with the sections as blips, and a scrolling log
    const cx = 2400, cy = 1260, r = 100;
    ctx.strokeStyle = rgba('teal', 0.3); ctx.lineWidth = 1.2;
    for (const k of [1, 0.66, 0.33]) { ctx.beginPath(); ctx.arc(cx, cy, r * k, 0, 7); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.stroke();
    const ang = (t * 0.9) % (Math.PI * 2);
    const g = ctx.createConicGradient ? ctx.createConicGradient(ang - 0.9, cx, cy) : null;
    if (g) { g.addColorStop(0, rgba('teal', 0)); g.addColorStop(0.143, rgba('teal', 0.28)); g.addColorStop(0.1431, rgba('teal', 0)); g.addColorStop(1, rgba('teal', 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); }
    ctx.strokeStyle = rgba('teal', 0.8); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r); ctx.stroke();
    SEC.forEach(s => {   // the sections laid out like a plan of the site
      const bx = cx + (s.a[0] - 1350) / 1250 * r * 0.95, by = cy + (s.a[1] - 820) / 650 * r * 0.9;
      const ba = Math.atan2(by - cy, bx - cx), da = ((ang - ba) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const glow = s === cur ? 1 : clamp(1 - da / 2.5) * 0.8 + 0.15;
      ctx.fillStyle = rgba(s === cur ? 'mauve' : 'teal', glow); ctx.beginPath(); ctx.arc(bx, by, s === cur ? 4.5 : 3, 0, 7); ctx.fill();
    });
    txt('N', cx, cy - r - 8, 'teal', 14, 700, 'center', 0.8);
    txt('LAGEPLAN', cx - r, cy + r + 30, 'overlay2', 13, 600, 'left');
    txt(`${SEC.length} ABSCHNITTE`, cx + r, cy + r + 30, 'teal', 13, 600, 'right', 0.8);
  }

  function drawFrame(t) {   // the screen's corner marks and a status line along the top
    ctx.strokeStyle = rgba('lavender', 0.35); ctx.lineWidth = 2;
    brackets(24, 22, IW - 24, IH - 22, 'lavender', 0.3, 60);
    const blink = Math.floor(t * 2) % 2;
    txt('● SCAN AKTIV', 690, 52, blink ? 'teal' : 'overlay0', 14, 600);
    txt(`MODUS: EXPLOSIONSANSICHT  ·  SPREIZUNG ${SPREAD} PX  ·  REF NSW-1869`, 830, 52, 'overlay1', 14, 600);
  }


  // ---------------------------------------------------------------------------------------------- weather over the scene
  // The real weather at the castle falls over the picture: snow, rain (slanted by the wind), sleet, thunderstorms with
  // flashes, drifting fog. ?wx=snow|rain|sleet|thunder|fog|clear forces one for testing.
  const WX_TEST = qs.get('wx');
  let drops = [], dropKind = '', flash = 0, nextFlash = 0;
  function strength(w) {
    const d = (w.desc || '').toLowerCase();
    return /stark|heftig|schwer|heavy/.test(d) ? 1.6 : /leicht|niesel|light|patchy|vereinzelt/.test(d) ? 0.55 : 1;
  }
  function drawWeather(t, dt) {
    const kind = WX_TEST || (WX && Date.now() - WX.at < 3 * 36e5 ? WX.kind : 'clear');
    const k = WX_TEST ? 1 : WX ? strength(WX) : 1;
    const wind = WX && !WX_TEST ? -Math.sin(WX.dir * rad) * Math.min(WX.wind, 50) : 12;   // km/h towards the east (right)
    const snow = kind === 'snow' || kind === 'sleet', rain = kind === 'rain' || kind === 'sleet' || kind === 'thunder';
    if (kind !== dropKind) {
      dropKind = kind; drops = [];
      const n = Math.round((snow && rain ? 260 : snow ? 340 : rain ? 300 : 0) * k);
      for (let i = 0; i < n; i++) {
        const flake = snow && (!rain || i % 2);
        drops.push({ x: Math.random() * IW, y: Math.random() * IH, flake, z: 0.4 + Math.random() * 0.6, ph: Math.random() * 7 });
      }
    }
    for (const d of drops) {
      if (d.flake) {
        d.y += (35 + 70 * d.z) * dt; d.x += (wind * 2 * d.z + Math.sin(t * 0.8 + d.ph) * 18) * dt;
        ctx.fillStyle = rgba('text', 0.35 + 0.45 * d.z);
        ctx.beginPath(); ctx.arc(d.x, d.y, 1.2 + 2.6 * d.z, 0, 7); ctx.fill();
      } else {
        const vy = 900 + 700 * d.z, vx = wind * 12 * d.z, len = 26 + 34 * d.z;
        d.y += vy * dt; d.x += vx * dt;
        ctx.strokeStyle = rgba('sky', 0.22 + 0.4 * d.z); ctx.lineWidth = 1.4 + 1.4 * d.z;
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - vx / vy * len, d.y - len); ctx.stroke();
      }
      if (d.y > IH + 30) { d.y = -30; d.x = Math.random() * IW; }
      if (d.x > IW + 30) d.x -= IW + 60; else if (d.x < -30) d.x += IW + 60;
    }
    if (kind === 'fog') {   // slow, wide veils of mist drifting across
      for (let i = 0; i < 6; i++) {
        const y = 300 + i * 200 + Math.sin(t * 0.05 + i) * 40, x = ((t * (8 + i * 3) + i * 700) % (IW + 1600)) - 800;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 900);
        g.addColorStop(0, rgba('lavender', 0.2)); g.addColorStop(0.5, rgba('lavender', 0.1)); g.addColorStop(1, rgba('lavender', 0));
        ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.3); ctx.translate(-x, -y);
        ctx.fillStyle = g; ctx.fillRect(x - 900, y - 900, 1800, 1800); ctx.restore();
      }
    }
    if (kind === 'thunder') {   // now and then lightning: one or two quick flashes
      if (t > nextFlash) { flash = 1; nextFlash = t + 8 + Math.random() * 20; if (Math.random() < 0.6) setTimeout(() => { flash = 0.8; }, 140); }
      if (flash > 0.01) { ctx.fillStyle = rgba('lavender', 0.22 * flash); ctx.fillRect(0, 0, IW, IH); flash *= Math.pow(0.02, dt); }
    }
  }

  requestAnimationFrame(frame);
})();
