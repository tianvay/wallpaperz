/* Mocha wallpaper engine
 * Layer 1 (WebGL): the picture, with per-pixel effects driven by mask.png
 *   R = water   ripples the real pixels + moving sparkle streaks; with scene.fall > 0 it falls instead (waterfall)
 *   G = sky     slow flowing warp (clouds billow); scene.skyFlow = {speed, scale, shade} tunes it;
 *               shade > 0 adds drifting light and shadow so soft fog visibly billows
 *   B = lights  per-cell breathing / flicker (windows, lamps, foam)
 *   A = fog     drifting fog/haze tinted with scene.fog.color
 * Layer 2 (canvas 2D): overlay effects listed in scene.effects
 * Coordinates are image pixels (scene.width x scene.height); the page covers the screen like CSS "cover".
 * Debug: add #view=x,y,w,h to the URL to zoom onto a region.
 */
(() => {
  const S = window.SCENE;
  const IW = S.width || 2560, IH = S.height || 1440;
  const P = { rosewater:'#f5e0dc', flamingo:'#f2cdcd', pink:'#f5c2e7', mauve:'#cba6f7', red:'#f38ba8',
    maroon:'#eba0ac', peach:'#fab387', yellow:'#f9e2af', green:'#a6e3a1', teal:'#94e2d5', sky:'#89dceb',
    sapphire:'#74c7ec', blue:'#89b4fa', lavender:'#b4befe', text:'#cdd6f4', subtext1:'#bac2de',
    overlay2:'#9399b2', surface0:'#313244', base:'#1e1e2e', mantle:'#181825', crust:'#11111b', white:'#ffffff' };
  const col = c => P[c] || c;
  const rgb = c => { const h = col(c).slice(1); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[(Math.random() * a.length) | 0];
  const cfg = { fps: 30, paused: false, speed: 1 };

  const glc = document.getElementById('gl'), fx = document.getElementById('fx');
  let ctx = fx.getContext('2d');      // effects draw through ctx; the sky layer swaps it for its own canvas
  let dpr = 1, sc = 1, ox = 0, oy = 0;

  function resize() {
    dpr = window.devicePixelRatio || 1;
    for (const c of [glc, fx]) { c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr); }
    const m = /view=([\d.]+),([\d.]+),([\d.]+),([\d.]+)/.exec(location.hash);
    const [vx, vy, vw, vh] = m ? m.slice(1).map(Number) : [0, 0, IW, IH];
    sc = Math.max(fx.width / vw, fx.height / vh);
    ox = (fx.width - vw * sc) / 2 - vx * sc;
    oy = (fx.height - vh * sc) / 2 - vy * sc;
  }
  addEventListener('resize', resize); addEventListener('hashchange', resize); resize();

  const load = src => new Promise((ok, err) => { const i = new Image(); i.onload = () => ok(i); i.onerror = err; i.src = src; });

  // ------------------------------------------------------------------ WebGL base layer
  const VS = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
  const FS = `precision highp float;
uniform sampler2D img, msk; uniform vec2 res, isz, off; uniform float scl, t;
uniform vec4 amp; uniform vec3 fogc; uniform vec4 prm; uniform vec4 ext;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for(int i=0;i<4;i++){ s += a*n(p); p = p*2.03 + 7.1; a *= .5; } return s; }
void main(){
  vec2 fc = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y);
  vec2 px = (fc - off) / scl;                 // image pixel
  vec2 uv = px / isz;
  vec4 m = texture2D(msk, uv);
  vec2 d = vec2(0.);
  // water: each row sways left/right on its own phase (standing pattern, nothing travels vertically)
  if (m.r > 0. && prm.w > 0.) {   // waterfall: long streaky noise scrolling downward bends the real pixels
    float fy = px.y * 0.012 - t * prm.w;
    d.x += (n(vec2(px.x * 0.08, fy)) - 0.5) * 3. * m.r * amp.x;
    d.y += (n(vec2(px.x * 0.05 + 3., fy * 0.7)) - 0.5) * 8. * m.r * amp.x;
  } else if (m.r > 0.) {
    float k = prm.x;
    float row = floor(px.y * 0.5 * k);
    float ph = h(vec2(row, 3.)) * 6.283;
    float wv = sin(t * (0.6 + h(vec2(row, 7.)) * 0.8) + ph + px.x * 0.006);
    d.x += wv * 1.4 * m.r * amp.x;
  }
  // sky: slow flowing warp
  if (m.g > 0.) {
    vec2 q = px * 0.0025 * ext.y;
    d += (vec2(fbm(q + vec2(t*0.03*ext.x, 0.)), fbm(q + vec2(5.2, t*0.025*ext.x))) - 0.5) * 18. * m.g * amp.y;
  }
  vec2 suv = (px + d) / isz;
  // don't pull pixels from outside the effect region (keeps shorelines crisp)
  if (texture2D(msk, suv).r + texture2D(msk, suv).g < 0.05 && (m.r + m.g) > 0.) suv = uv;
  vec3 c = texture2D(img, suv).rgb;
  if (m.r > 0. && prm.w > 0.) {   // waterfall: darker sheets and bright threads rushing down
    float s1 = n(vec2(px.x * 0.18, px.y * 0.02 - t * prm.w * 1.6));
    float s2 = n(vec2(px.x * 0.06 + 11., px.y * 0.007 - t * prm.w * 0.9));
    c = mix(c, c * 0.84, (1. - s2) * 0.6 * m.r * amp.x) + pow(s1, 3.) * 0.28 * m.r * amp.x;
  }
  if (m.r > 0. && prm.z > 0.) { // optional sparkle: short horizontal glints drifting sideways
    float s = n(vec2(px.x*0.03 - t*0.35, floor(px.y*0.4)));
    c += vec3(1.) * pow(max(s - 0.75, 0.) / 0.25, 3.) * 0.25 * m.r * prm.z;
  }
  if (m.g > 0. && ext.w > 0.) { // billowing: two drifting noise layers cross, crests catch light, troughs sink
    vec2 q = px * vec2(0.0035, 0.008);
    float b = fbm(q + vec2(t * 0.045, t * 0.012)) * 0.6 + fbm(q * 1.7 + vec2(-t * 0.03, 3.1 + t * 0.02)) * 0.4;
    c *= 1. + (smoothstep(0.25, 0.75, b) - 0.5) * ext.w * m.g;
  }
  if (m.b > 0.) { // lights: breathe in place; each area has its own phase and tempo, nothing moves across the image
    vec2 q = px / prm.y;
    float ph = n(q * 0.35) * 6.283, sp = 0.3 + n(q * 0.35 + 9.1) * 0.6;
    float br = 0.5 + 0.5 * sin(t * sp + ph * 3.);
    c *= mix(1., 0.88 + 0.24 * br, m.b * amp.z);
  }
  if (m.a > 0.) { // drifting fog
    float f = fbm(vec2(px.x * 0.0018 - t * 0.022 * ext.z, px.y * 0.006 + t * 0.004 * (ext.z - 1.)));
    f = smoothstep(0.3, 0.85, f);
    c = mix(c, fogc, f * m.a * amp.w);
  }
  gl_FragColor = vec4(c, 1.);
}`;
  let gl, prog, U = {}, glOK = false, baseImg = null;

  async function initGL() {
    baseImg = await load(S.background || 'background.jpg');
    const maskImg = S.mask ? await load(S.mask).catch(() => null) : null;
    gl = glc.getContext('webgl', { premultipliedAlpha: false, antialias: false });
    if (!gl) return;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(s); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = (unit, im) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (im) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0])); };
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    tex(0, baseImg); tex(1, maskImg);
    for (const n of ['img', 'msk', 'res', 'isz', 'off', 'scl', 't', 'amp', 'fogc', 'prm', 'ext']) U[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(U.img, 0); gl.uniform1i(U.msk, 1);
    const a = S.amp || {};
    gl.uniform4f(U.amp, a.water ?? 1, a.sky ?? 1, a.lights ?? 1, a.fog ?? 1);
    gl.uniform3fv(U.fogc, rgb((S.fog && S.fog.color) || 'lavender'));
    gl.uniform4f(U.prm, S.waterScale || 1, S.lightCell || 6, S.sparkle || 0, S.fall || 0);
    const sf = S.skyFlow || {};
    gl.uniform4f(U.ext, sf.speed || 1, sf.scale || 1, (S.fog && S.fog.speed) || 1, sf.shade || 0);
    glOK = true;
  }

  // A GPU reset (long sleep, the host suspending the WebView for a while) loses the canvases: the WebGL picture
  // goes blank while the 2D effects keep running, and cached 2D sprites come back empty. Draw the picture in 2D
  // straight away, then reload the page once the GPU is back (at most once a minute, so a flaky driver can't loop).
  function lost() { glOK = false; }
  function recover() {
    const t = +sessionStorage.getItem('mochaReload') || 0;
    if (Date.now() - t < 60000) return;
    sessionStorage.setItem('mochaReload', Date.now()); location.reload();
  }
  glc.addEventListener('webglcontextlost', e => { e.preventDefault(); lost(); });
  glc.addEventListener('webglcontextrestored', recover);
  fx.addEventListener('contextlost', lost);
  fx.addEventListener('contextrestored', recover);

  function drawGL(T) {
    if (!glOK) return;
    gl.viewport(0, 0, glc.width, glc.height);
    gl.uniform2f(U.res, glc.width, glc.height);
    gl.uniform2f(U.isz, IW, IH);
    gl.uniform2f(U.off, ox, oy);
    gl.uniform1f(U.scl, sc);
    gl.uniform1f(U.t, T);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // ------------------------------------------------------------------ overlay helpers
  const sprites = {};
  // glow sprite; scene.glowStyle 'classic' = the softer 64px falloff used by Mocha Forest
  function glow(c) {
    if (sprites[c]) return sprites[c];
    const classic = S.glowStyle === 'classic', sz = classic ? 64 : 128, r = sz / 2;
    const s = document.createElement('canvas'); s.width = s.height = sz;
    const g = s.getContext('2d'), gr = g.createRadialGradient(r, r, 0, r, r, r);
    const hx = col(c);
    if (classic) { gr.addColorStop(0, hx); gr.addColorStop(0.25, hx + 'aa'); gr.addColorStop(1, hx + '00'); }
    else { gr.addColorStop(0, hx); gr.addColorStop(0.2, hx + 'aa'); gr.addColorStop(0.5, hx + '33'); gr.addColorStop(1, hx + '00'); }
    g.fillStyle = gr; g.fillRect(0, 0, sz, sz);
    return (sprites[c] = s);
  }
  const drawGlow = (c, x, y, r, a) => { if (a <= 0) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(glow(c), x - r, y - r, r * 2, r * 2); };

  // ------------------------------------------------------------------ overlay effects
  const make = {
    // twinkling stars  {points:[[x,y,size]], color, scale, alpha, sizeK, alphaK, minSize, spMin, layer}
    stars(e) {
      const st = e.points.map(([x, y, s]) => ({ x, y, s: Math.max(e.minSize || 0, s || 2), ph: rnd(0, 6.28), sp: rnd(e.spMin ?? 0.5, 2.2) }));
      return { add: true, layer: e.layer, draw(T) { for (const s of st) { const k = 0.5 + 0.5 * Math.sin(T * s.sp + s.ph);
        drawGlow(e.color || 'lavender', s.x, s.y, (3 + k * 4 + s.s * (e.sizeK ?? 0.6)) * (e.scale || 1), (0.1 + k * (e.alphaK ?? 0.6)) * (e.alpha || 1)); } } };
    },
    // flat tapered cloud streaks drifting right (Mocha Forest style)  {count, y0, y1, speed, colors}
    streakClouds(e) {
      const y0 = e.y0 ?? 150, y1 = e.y1 ?? 540;
      const mk = x => {
        const y = rnd(y0, y1), t = (y - y0) / (y1 - y0);
        const cols = e.colors || (t < 0.35 ? ['overlay2', 'blue'] : t < 0.7 ? ['blue', 'sapphire', 'lavender'] : ['lavender', 'sky', 'rosewater']);
        const parts = [], n = 1 + (Math.random() * 3 | 0);
        for (let i = 0; i < n; i++) parts.push({ dx: rnd(-80, 120), dy: i * rnd(9, 16), len: rnd(140, 460) * (1 - i * 0.2), h: rnd(3, 11) });
        return { x: x ?? rnd(-500, IW), y, parts, color: col(pick(cols)), a: rnd(0.18, 0.42) * (0.6 + t * 0.6), v: rnd(5, 16) * (0.6 + t * 0.6) };
      };
      const cs = Array.from({ length: e.count || 16 }, () => mk());
      return { layer: 'back', draw(T, dt) { for (const cl of cs) {
        cl.x += cl.v * (e.speed || 1) * dt;
        if (cl.x > IW + 100) Object.assign(cl, mk(-600));
        ctx.fillStyle = cl.color; ctx.globalAlpha = cl.a;
        for (const p of cl.parts) { const x = cl.x + p.dx, y = cl.y + p.dy, L = p.len, h = p.h;
          ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + L * 0.28, y); ctx.lineTo(x + L, y + h * 0.35); ctx.lineTo(x + L * 0.82, y + h);
          ctx.closePath(); ctx.fill(); }
      } } };
    },
    // falling water streaks clipped to the falls + mist puffs at the base  {falls:[{x,y,w,h}], mist:{x0,x1,y,count}}
    waterfall(e) {
      const falls = e.falls, streaks = [];
      for (const f of falls) for (let i = 0; i < f.w * 3; i++)
        streaks.push({ f, x: f.x + rnd(0, f.w), y: rnd(0, f.h), len: rnd(6, 18), v: rnd(35, 65),
          c: col(pick(['rosewater', 'white', 'white', 'yellow'])), a: rnd(0.3, 0.75), w: rnd(0.8, 1.6) });
      const M = e.mist;
      const newMist = init => ({ x: rnd(M.x0, M.x1), y: M.y, vx: rnd(-5, 5), vy: rnd(-7, -2), r: rnd(6, 14), life: init ? rnd(0, 3) : 0, max: rnd(2, 4) });
      const mist = Array.from({ length: M.count || 10 }, () => newMist(true));
      return { add: false, draw(T, dt) {
        ctx.save(); ctx.beginPath(); for (const f of falls) ctx.rect(f.x, f.y, f.w, f.h); ctx.clip();
        for (const s of streaks) {
          s.y += s.v * dt; if (s.y > s.f.h + s.len) { s.y = -s.len; s.x = s.f.x + rnd(0, s.f.w); }
          ctx.globalAlpha = s.a; ctx.fillStyle = s.c; ctx.fillRect(s.x, s.f.y + s.y, s.w, s.len);
        }
        ctx.restore();
        for (let i = 0; i < mist.length; i++) { const m = mist[i]; m.life += dt;
          if (m.life > m.max) { mist[i] = newMist(false); continue; }
          m.x += m.vx * dt; m.y += m.vy * dt;
          const k = m.life / m.max, r = m.r * (1 + k * 1.5);
          drawGlow(M.color || 'rosewater', m.x, m.y, r, Math.sin(k * Math.PI) * 0.22); }
      } };
    },
    // breathing light halo  {x,y,r,color,alpha,speed,blink,ph}  blink = on/off beacon; equal ph = flicker in sync
    glows(e) {
      const gs = e.items.map(g => ({ ...g, ph: g.ph ?? rnd(0, 6.3), st: rnd(6, 18) }));
      return { add: true, draw(T) { for (const g of gs) {
        let k;
        if (g.blink) { const p = ((T * (g.speed || 1) + g.ph) % 2.2); k = p < 0.12 ? 1 : p < 0.24 ? 0.35 : 0; }
        else k = 0.75 + 0.25 * Math.sin(T * (g.speed || 1) + g.ph)   // smooth candle-like flicker, no per-frame jitter
          + (g.flicker ? g.flicker * (0.5 * Math.sin(T * 7.3 + g.ph) + 0.3 * Math.sin(T * 12.9 + g.ph * 2.1) + 0.2 * Math.sin(T * 3.1 + g.ph * 0.7)) : 0);
        if (g.stutter) {   // old bulb: every 6-18 s a short burst of drop-outs
          if (T > g.st + 0.9) g.st = T + rnd(6, 18);
          if (T > g.st) k *= [1, 0.2, 0.9, 0.1, 1, 0.4, 1][Math.floor((T - g.st) / 0.13) % 7];
        }
        drawGlow(g.color || 'yellow', g.x, g.y, g.r * (g.blink ? 1 : (0.9 + 0.1 * k)), k * (g.alpha ?? 0.6));
      } } };
    },
    // a light that only comes now and then: every few tens of seconds it swells up, holds briefly and fades
    // (e.g. a sleeping cat's eyes glimmering)  {items:[{x,y,r,color,alpha}], every:[min,max], rise, hold, fall, core (true or a colour)}
    flare(e) {
      const ev = e.every || [30, 50], up = e.rise ?? 0.8, hold = e.hold ?? 0.6, dn = e.fall ?? 1.4;
      let at = rnd(ev[0] * 0.3, ev[1]);
      return { add: true, draw(T) {
        if (T > at + up + hold + dn) at = T + rnd(ev[0], ev[1]);
        const d = T - at; if (d < 0) return;
        let k = d < up ? d / up : d < up + hold ? 1 : 1 - (d - up - hold) / dn;
        k = k * k * (3 - 2 * k) * (0.9 + 0.1 * Math.sin(T * 9));   // smooth, with a faint ember shimmer
        for (const g of e.items) { drawGlow(g.color || 'peach', g.x, g.y, g.r, k * (g.alpha ?? 0.7));
          if (e.core) drawGlow(e.core === true ? 'yellow' : e.core, g.x, g.y, g.r * 0.3, k * 0.8); }
      } };
    },
    // short horizontal glints on water  {points:[[x,y]], colors, count, size, wMin, drift, nearY, nearColors, nearSize}
    glints(e) {
      const pts = e.points, live = [];
      const mk = () => { const [x, y] = pick(pts); const near = e.nearY != null && y < e.nearY;
        const size = near ? e.nearSize : (e.size || 12), cols = near ? e.nearColors : (e.colors || ['text', 'white']);
        return { x, y, w: e.wMin != null ? rnd(e.wMin, size) : rnd(0.5, 1) * size, life: 0, max: rnd(0.8, 2.6), c: col(pick(cols)) }; };
      for (let i = 0; i < (e.count || 60); i++) { const g = mk(); g.life = rnd(0, g.max); live.push(g); }
      return { add: true, draw(T, dt) { for (let i = 0; i < live.length; i++) { const g = live[i]; g.life += dt;
        if (g.life > g.max) { live[i] = mk(); continue; }
        g.y += (e.drift || 0) * dt;
        const k = Math.sin(g.life / g.max * Math.PI); ctx.globalAlpha = k * (e.alpha || 0.55); ctx.fillStyle = g.c;
        const w = g.w * (0.6 + 0.4 * k); ctx.fillRect(g.x - w / 2, g.y, w, (e.thick || 1.6)); } } };
    },
    // vertical light beams pulsing  {items:[{x,y,w,h,color}]}
    beams(e) {
      const bs = e.items.map(b => {
        const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d');
        const gr = g.createLinearGradient(0, 256, 0, 0); const hx = col(b.color || 'sky');
        gr.addColorStop(0, hx + 'cc'); gr.addColorStop(0.6, hx + '33'); gr.addColorStop(1, hx + '00');
        g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
        const hg = g.createLinearGradient(0, 0, 64, 0);
        hg.addColorStop(0, 'rgba(255,255,255,0)'); hg.addColorStop(0.5, 'rgba(255,255,255,1)'); hg.addColorStop(1, 'rgba(255,255,255,0)');
        g.globalCompositeOperation = 'destination-in'; g.fillStyle = hg; g.fillRect(0, 0, 64, 256);
        return { ...b, c, ph: rnd(0, 6.3) };
      });
      return { add: true, draw(T) { for (const b of bs) {
        const sway = Math.sin(T * 0.25 + b.ph) * (b.sway || 0);
        ctx.globalAlpha = (b.alpha || 0.35) * (0.6 + 0.4 * Math.sin(T * 0.5 + b.ph));
        ctx.save(); ctx.translate(b.x, b.y + b.h); ctx.rotate(sway); ctx.drawImage(b.c, -b.w / 2, -b.h, b.w, b.h); ctx.restore();
      } } };
    },
    // chimney smoke / steam  {x,y,color,drift,rise,rate,alpha,size,spread,wobble,life:[min,max]}
    smoke(e) {
      const ps = [];
      return { add: false, draw(T, dt) {
        if (Math.random() < dt * (e.rate || 2.5)) ps.push({ x: e.x + rnd(-1, 1) * (e.spread || 2), y: e.y, r: rnd(4, 7) * (e.size || 1), life: 0,
          max: rnd(...(e.life || [5, 8])), ph: rnd(0, 6.3) });
        for (let i = ps.length - 1; i >= 0; i--) { const p = ps[i]; p.life += dt; if (p.life > p.max) { ps.splice(i, 1); continue; }
          const k = p.life / p.max; p.y -= dt * (e.rise || 9); p.x += dt * (e.drift ?? -14) * (0.3 + k);
          if (e.wobble) p.x += Math.sin(T * 1.7 + p.ph + p.life * 1.3) * e.wobble * (0.4 + k) * dt;   // billowing: each puff weaves
          drawGlow(e.color || 'overlay2', p.x, p.y, p.r * (1 + k * 4), Math.sin(k * Math.PI) * (e.alpha || 0.18)); } } };
    },
    // drifting flat clouds (puffy or streaks), drawn under the foreground cutout
    clouds(e) {
      const cs = [];
      const mk = x => { const y = rnd(e.y0, e.y1), s = rnd(0.6, 1.4) * (e.size || 1);
        const puffs = []; const n = 3 + (Math.random() * 4 | 0);
        for (let i = 0; i < n; i++) puffs.push({ dx: i * 34 * s + rnd(-8, 8), dy: -Math.sin(i / (n - 1) * Math.PI) * rnd(14, 30) * s, r: rnd(22, 38) * s * (1 - Math.abs(i / (n - 1) - 0.5) * 0.6) });
        return { x: x ?? rnd(-300, IW), y, s, puffs, w: n * 34 * s, v: rnd(4, 12) * (e.speed || 1), c: col(pick(e.colors || ['rosewater'])), a: rnd(0.25, 0.5) * (e.alpha || 1) }; };
      for (let i = 0; i < (e.count || 8); i++) cs.push(mk());
      return { layer: 'back', draw(T, dt) { for (let i = 0; i < cs.length; i++) { const c = cs[i]; c.x += c.v * dt;
        if (c.x > IW + 200) { cs[i] = mk(-c.w - 200); continue; }
        ctx.globalAlpha = c.a; ctx.fillStyle = c.c; ctx.beginPath();
        for (const p of c.puffs) { ctx.moveTo(c.x + p.dx + p.r, c.y + p.dy); ctx.arc(c.x + p.dx, c.y + p.dy, p.r, 0, 6.3); }
        ctx.rect(c.x - 10 * c.s, c.y, c.w + 10 * c.s, 14 * c.s); ctx.fill(); } } };
    },
    // thin flat light lines on water, drifting sideways and fading in/out  {points:[[x,y]], colors, count, len}
    streaks(e) {
      const pts = e.points, live = [];
      const mk = () => { const [x, y] = pick(pts); return { x, y, len: rnd(0.4, 1) * (e.len || 80), v: rnd(-1, 1) * (e.speed || 6),
        life: 0, max: rnd(3, 7), c: col(pick(e.colors || ['text'])) }; };
      for (let i = 0; i < (e.count || 30); i++) { const s = mk(); s.life = rnd(0, s.max); live.push(s); }
      return { add: false, draw(T, dt) { for (let i = 0; i < live.length; i++) { const s = live[i]; s.life += dt; s.x += s.v * dt;
        if (s.life > s.max) { live[i] = mk(); continue; }
        const k = Math.sin(s.life / s.max * Math.PI); ctx.globalAlpha = k * (e.alpha || 0.35); ctx.fillStyle = s.c;
        const l = s.len * (0.7 + 0.3 * k); ctx.fillRect(s.x - l / 2, s.y, l, e.thick || 2); } } };
    },
    // an image layer whose opacity swells and fades (e.g. foam washing in)  {src,x,y,min,max,speed,ph,add}
    pulse(e) {
      const im = new Image(); im.src = e.src;
      return { add: !!e.add, draw(T) { if (!im.complete || !im.naturalWidth) return;
        const lo = e.min || 0, hi = e.max ?? 1, x0 = e.x || 0, y0 = e.y || 0;
        if (!e.wave) {
          const k = 0.5 + 0.5 * Math.sin(T * (e.speed || 0.5) + (e.ph || 0));
          ctx.globalAlpha = lo + (hi - lo) * k * k; ctx.drawImage(im, x0, y0); return;
        }
        // wave: brightness travels along x in soft swells (foam washing in along the shore)
        const sw = 24, W2 = im.naturalWidth, H2 = im.naturalHeight, len = e.wave.length || 700, dir = e.wave.dir || 1;
        for (let x = 0; x < W2; x += sw) {
          const ph = (x / len) * 6.283 * dir - T * (e.speed || 0.5);
          const k = Math.pow(0.5 + 0.5 * Math.sin(ph), 3);
          if (k < 0.02) continue;
          ctx.globalAlpha = lo + (hi - lo) * k;
          ctx.drawImage(im, x, 0, Math.min(sw + 1, W2 - x), H2, x0 + x, y0, Math.min(sw + 1, W2 - x), H2);
        } } };
    },
    // individual windows switching off and on  {items:[[x,y,w,h,'#facade']], off:0.1, onTime:[min,max], offTime:[min,max]}
    // with {src}: items are [x,y,w,h] boxes and "off" shows that exact patch of the inpainted lights-off image
    windows(e) {
      const on = e.onTime || [10, 70], off = e.offTime || [4, 25], fade = e.fade || 0.6;
      const img = e.src ? Object.assign(new Image(), { src: e.src }) : null;
      const ws = e.items.map(([x, y, w, h, c]) => {
        const lit = Math.random() > (e.off ?? 0.1);
        return { x, y, w, h, c, lit, at: -10, next: rnd(0, lit ? on[1] : off[1]) };
      });
      return { add: false, draw(T) { for (const w of ws) {
        if (T > w.next) { w.lit = !w.lit; w.at = T; w.next = T + (w.lit ? rnd(on[0], on[1]) : rnd(off[0], off[1])); }
        const k = Math.min(1, (T - w.at) / fade);       // 0..1 progress of the last switch
        const dark = w.lit ? 1 - k : k;                 // 1 = fully dark
        if (dark <= 0.01) continue;
        ctx.globalAlpha = dark * (e.alpha ?? 1);
        if (img) { if (img.complete && img.naturalWidth) ctx.drawImage(img, w.x, w.y, w.w, w.h, w.x, w.y, w.w, w.h); }
        else { ctx.fillStyle = w.c; ctx.fillRect(w.x - 0.5, w.y - 0.5, w.w + 1, w.h + 1); }
      } } };
    },
    // a blinking plane crossing the sky  {y, speed, dir (1 = to the right, -1 = to the left), x0, x1}
    plane(e) {
      const dir = e.dir || 1, x0 = e.x0 ?? -50, x1 = e.x1 ?? IW + 50, off = rnd(0, 1.4);
      let x = rnd(x0, x1), y = e.y;
      return { add: true, draw(T, dt) { x += dt * (e.speed || 18) * dir;
        if (dir > 0 ? x > x1 : x < x0) { x = dir > 0 ? x0 : x1; y = e.y + rnd(-40, 40); }
        const t = T + off, b = (t % 1.4) < 0.1;
        drawGlow('red', x, y, b ? 10 : 4, b ? 0.9 : 0.35); drawGlow('white', x + 6 * dir, y, 3, 0.5 + ((t + 0.7) % 1.4 < 0.08 ? 0.5 : 0)); } };
    },
    // rare shooting stars  {x0,x1,y0,y1, every:[min,max] seconds, color}
    shootingStar(e) {
      const every = e.every || [12, 40]; let next = rnd(3, every[1]), s = null;
      return { add: true, draw(T, dt) {
        if (!s && T > next) { const a = rnd(0.35, 0.7) * (Math.random() < 0.5 ? 1 : -1);
          s = { x: rnd(e.x0, e.x1), y: rnd(e.y0, e.y1), vx: Math.cos(a) * 520 * Math.sign(a), vy: Math.abs(Math.sin(a)) * 520, life: 0, max: rnd(0.6, 1.1) }; }
        if (!s) return;
        s.life += dt; const k = s.life / s.max;
        if (k >= 1) { s = null; next = T + rnd(every[0], every[1]); return; }
        const x = s.x + s.vx * s.life, y = s.y + s.vy * s.life, len = 0.18;
        const g = ctx.createLinearGradient(x, y, x - s.vx * len, y - s.vy * len);
        const hx = col(e.color || 'rosewater'); g.addColorStop(0, hx); g.addColorStop(1, hx + '00');
        ctx.globalAlpha = Math.sin(k * Math.PI) * (e.alpha || 0.9); ctx.strokeStyle = g; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - s.vx * len, y - s.vy * len); ctx.stroke();
        drawGlow('white', x, y, 6, Math.sin(k * Math.PI) * 0.8);
      } };
    },
    // expanding flat rings on water  {points:[[x,y]], every:[min,max], size, color, alpha, squash}
    ripples(e) {
      const every = e.every || [2, 6], rs = []; let next = rnd(0, every[1]);
      return { add: false, draw(T, dt) {
        while (T > next) { const [x, y, max] = pick(e.points);   // persp:[y0,y1] = rings grow from far (y0) to near (y1); a third
                                                                  // value per point caps the ring's radius there
          const sc = e.persp ? Math.max(0.25, Math.min(1, (y - e.persp[0]) / (e.persp[1] - e.persp[0]))) : 1;
          rs.push({ x, y, sc, max: max ?? Infinity, life: 0, dur: rnd(...(e.life || [2.2, 3.5])), n: Math.random() < 0.5 ? 2 : 1 });
          next += rnd(every[0], every[1]);
          if (next < T - 1) next = T; }
        ctx.strokeStyle = col(e.color || 'text'); ctx.lineWidth = e.width || 1.4;
        for (let i = rs.length - 1; i >= 0; i--) { const r = rs[i]; r.life += dt; const k = r.life / r.dur;
          if (k >= 1) { rs.splice(i, 1); continue; }
          for (let j = 0; j < r.n; j++) { const kk = k - j * 0.25; if (kk <= 0) continue;
            const rad = Math.min((e.size || 22) * (r.sc || 1), r.max) * kk, ry = rad * (e.squash || 0.28), a = (1 - kk) * (e.alpha || 0.5);
            if (e.shade) {   // puddle style: bright far rim, dark near rim (the ring bends the reflection)
              ctx.globalAlpha = a; ctx.strokeStyle = col(e.color || 'text');
              ctx.beginPath(); ctx.ellipse(r.x, r.y, rad, ry, 0, Math.PI, 2 * Math.PI); ctx.stroke();
              ctx.globalAlpha = a * 0.8; ctx.strokeStyle = col(e.shade);
              ctx.beginPath(); ctx.ellipse(r.x, r.y + 0.8, rad, ry, 0, 0, Math.PI); ctx.stroke();
            } else {
              ctx.globalAlpha = a;
              ctx.beginPath(); ctx.ellipse(r.x, r.y, rad, ry, 0, 0, 6.283); ctx.stroke();
            } } }
      } };
    },
    // a small flat sailboat drifting along the horizon, fading in/out at the ends  {y, x0, x1, speed, color, scale}
    sailboat(e) {
      let x = rnd(e.x0, e.x1); const dir = e.dir || 1, s = e.scale || 1;
      return { add: false, draw(T, dt) { x += (e.speed || 4) * dir * dt;
        if (dir > 0 ? x > e.x1 : x < e.x0) x = dir > 0 ? e.x0 : e.x1;
        const edge = Math.min(x - e.x0, e.x1 - x) / 60, a = Math.max(0, Math.min(1, edge)) * (e.alpha || 0.8);
        const y = e.y + Math.sin(T * 1.3) * 0.6;
        ctx.globalAlpha = a; ctx.fillStyle = col(e.color || 'surface0');
        ctx.beginPath(); ctx.moveTo(x - 9 * s, y - 3 * s); ctx.lineTo(x + 9 * s, y - 3 * s); ctx.lineTo(x + 6 * s, y); ctx.lineTo(x - 6 * s, y); ctx.fill();   // hull
        ctx.beginPath(); ctx.moveTo(x, y - 4 * s); ctx.lineTo(x, y - 22 * s); ctx.lineTo(x + 8 * s, y - 5 * s); ctx.fill();                                   // main sail
        ctx.beginPath(); ctx.moveTo(x - 1.5 * s, y - 5 * s); ctx.lineTo(x - 1.5 * s, y - 17 * s); ctx.lineTo(x - 7 * s, y - 5 * s); ctx.fill();               // jib
      } };
    },
    // a few birds gliding and flapping  {y0,y1,count,color}
    birds(e) {
      const bs = Array.from({ length: e.count || 4 }, () => ({ x: rnd(0, IW), y: rnd(e.y0, e.y1), v: rnd(20, 35), ph: rnd(0, 6.3), s: rnd(0.7, 1.2) }));
      return { add: false, draw(T, dt) { ctx.strokeStyle = col(e.color || 'surface0'); ctx.lineWidth = 2; ctx.globalAlpha = e.alpha || 0.7;
        for (const b of bs) { b.x += b.v * dt; b.y += Math.sin(T * 0.4 + b.ph) * 0.1; if (b.x > IW + 40) { b.x = -40; b.y = rnd(e.y0, e.y1); }
          const f = Math.sin(T * 6 + b.ph) * 5 * b.s, w = 9 * b.s;
          ctx.beginPath(); ctx.moveTo(b.x - w, b.y - f); ctx.quadraticCurveTo(b.x - w / 2, b.y - 3 * b.s, b.x, b.y);
          ctx.quadraticCurveTo(b.x + w / 2, b.y - 3 * b.s, b.x + w, b.y - f); ctx.stroke(); } } };
    },
    // big soft mist banks drifting sideways, swelling and fading  {x0,x1,y0,y1,count,w,h,color,alpha,speed,clip}
    // clip = polygon [[x,y],...] the banks stay inside (e.g. everything behind a foreground cliff)
    haze(e) {
      const mk = init => ({ x: rnd(e.x0, e.x1), y: rnd(e.y0, e.y1), w: rnd(0.6, 1.3) * (e.w || 500), h: rnd(0.6, 1.3) * (e.h || 80),
        v: rnd(0.4, 1.2) * (e.speed || 6), life: init ? rnd(0, 30) : 0, max: rnd(22, 40) });
      const hs = Array.from({ length: e.count || 8 }, () => mk(true));
      return { add: false, draw(T, dt) {
        if (e.clip) { ctx.save(); ctx.beginPath(); e.clip.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.clip(); }
        for (let i = 0; i < hs.length; i++) { const h = hs[i]; h.life += dt; h.x += h.v * dt;
        if (h.life > h.max) { hs[i] = mk(false); continue; }
        const k = Math.sin(h.life / h.max * Math.PI), sw = 1 + 0.08 * Math.sin(T * 0.3 + i);
        ctx.globalAlpha = k * (e.alpha || 0.15);
        ctx.drawImage(glow(e.color || 'lavender'), h.x - h.w * sw, h.y - h.h, h.w * 2 * sw, h.h * 2); }
        if (e.clip) ctx.restore(); } };
    },
    // bats fluttering in loose, jittery loops around a roost  {x,y,rx:[min,max],ry:[min,max],count,color,alpha,size}
    bats(e) {
      const rx = e.rx || [60, 200], ry = e.ry || [20, 80];
      const bs = Array.from({ length: e.count || 6 }, () => ({ a: rnd(0, 6.3), w: rnd(0.35, 0.8) * (Math.random() < 0.5 ? -1 : 1),
        rx: rnd(rx[0], rx[1]), ry: rnd(ry[0], ry[1]), ph: rnd(0, 6.3), fr: rnd(13, 18), s: rnd(0.8, 1.2) * (e.size || 1), dx: rnd(-30, 30), dy: rnd(-15, 15) }));
      return { add: false, draw(T, dt) { ctx.fillStyle = col(e.color || 'crust'); ctx.globalAlpha = e.alpha || 0.85;
        for (const b of bs) {
          // bats never glide straight: the loop speed surges and the radius breathes, plus quick darting jitter
          b.a += b.w * (1 + 0.6 * Math.sin(T * 0.9 + b.ph)) * dt;
          const r = 0.75 + 0.25 * Math.sin(T * 0.23 + b.ph * 2);
          const x = e.x + b.dx + Math.cos(b.a) * b.rx * r + (Math.sin(T * 2.7 + b.ph) * 9 + Math.sin(T * 6.1 + b.ph * 3) * 3) * (e.size || 1);
          const y = e.y + b.dy + Math.sin(b.a) * b.ry * r + Math.sin(T * 3.9 + b.ph * 1.7) * 7 * (e.size || 1);
          const f = Math.sin(T * b.fr + b.ph), s = b.s, span = 10 * s, tip = -f * 6 * s;
          ctx.beginPath(); ctx.moveTo(x, y - 1.5 * s);
          for (const d of [-1, 1]) {   // each wing: curved leading edge, scalloped trailing edge
            ctx.moveTo(x, y - 1.5 * s);
            ctx.quadraticCurveTo(x + d * span * 0.5, y - 3 * s + tip * 0.6, x + d * span, y + tip);
            ctx.lineTo(x + d * span * 0.72, y + 1.5 * s + tip * 0.6); ctx.lineTo(x + d * span * 0.5, y + 0.6 * s + tip * 0.35);
            ctx.lineTo(x + d * span * 0.25, y + 2 * s + tip * 0.15); ctx.lineTo(x, y + 2.5 * s);
          }
          ctx.fill();
          ctx.beginPath(); ctx.ellipse(x, y + 0.5 * s, 1.6 * s, 3 * s, 0, 0, 6.283); ctx.fill();   // body
        } } };
    },
    // rain seen through a window, clipped to a mask image (white = glass) placed at x,y:
    // falling streaks outside, drops on the glass that now and then run down, and rare lightning
    // {mask, x, y, count, len, speed, slant, color, alpha, drops, flash:{every:[min,max], color, alpha, room}}
    rain(e) {
      const msk = Object.assign(new Image(), { src: e.mask });
      const off = document.createElement('canvas'), oc = off.getContext('2d');
      let w = 0, h = 0;
      const slant = e.slant ?? 0.12, len = e.len || 40, sp = e.speed || 900;
      const mkS = init => ({ x: rnd(-h * slant, w), y: init ? rnd(-len, h) : rnd(-h * 0.3, -len), l: rnd(0.5, 1) * len,
        v: rnd(0.75, 1.15) * sp, a: rnd(0.25, 1), lw: rnd(0.8, 1.6) });
      const mkD = () => ({ x: rnd(0, w), y: rnd(0, h), r: rnd(1.4, 3.6), v: 0, run: false, trail: [] });
      let streaks = [], drops = [];
      const fl = e.flash; let nextFlash = fl ? rnd(8, (fl.every || [20, 50])[1]) : Infinity, flashAt = -99;
      const flashK = T => { const d = T - flashAt; if (d < 0 || d > 1.2) return 0;   // double flicker, then a slow fade
        return d < 0.08 ? 1 : d < 0.16 ? 0.25 : d < 0.26 ? 0.85 : Math.max(0, 0.85 * (1 - (d - 0.26) / 0.94)) ** 2; };
      return { add: false, draw(T, dt) {
        if (!msk.complete || !msk.naturalWidth) return;
        if (!w) { w = off.width = msk.naturalWidth; h = off.height = msk.naturalHeight;
          streaks = Array.from({ length: e.count ?? 220 }, () => mkS(true)); drops = Array.from({ length: e.drops ?? 70 }, mkD); }
        if (T > nextFlash) { flashAt = T; nextFlash = T + rnd(...(fl.every || [20, 50])); }
        const fk = flashK(T);
        oc.globalCompositeOperation = 'source-over'; oc.clearRect(0, 0, w, h);
        if (fk > 0) { oc.globalAlpha = fk * (fl.alpha ?? 0.35); oc.fillStyle = col(fl.color || 'lavender'); oc.fillRect(0, 0, w, h); }
        oc.strokeStyle = col(e.color || 'lavender'); oc.lineCap = 'round';
        for (let i = 0; i < streaks.length; i++) { const s = streaks[i];
          s.y += s.v * dt; s.x += s.v * slant * dt;
          if (s.y > h + s.l) { streaks[i] = mkS(false); continue; }
          oc.globalAlpha = s.a * (e.alpha || 0.3) * (1 + fk); oc.lineWidth = s.lw;
          oc.beginPath(); oc.moveTo(s.x, s.y); oc.lineTo(s.x - s.l * slant, s.y - s.l); oc.stroke(); }
        // drops on the glass: mostly resting; one sometimes swells, runs down in a wobbly line and leaves a fading trail
        for (let i = 0; i < drops.length; i++) { const d = drops[i];
          if (!d.run && Math.random() < dt * 0.015) { d.run = true; d.v = rnd(20, 40); }
          if (d.run) { d.v = Math.min(d.v + dt * 60, 160); d.y += d.v * dt; d.x += Math.sin(d.y * 0.05 + i) * 0.4;
            if (Math.random() < dt * 25) d.trail.push({ x: d.x, y: d.y, r: d.r * rnd(0.3, 0.55), life: 0 });
            if (d.y > h + 10) { drops[i] = mkD(); continue; } }
          for (let j = d.trail.length - 1; j >= 0; j--) { const p = d.trail[j]; p.life += dt;
            if (p.life > 6) { d.trail.splice(j, 1); continue; }
            oc.globalAlpha = (1 - p.life / 6) * 0.35; oc.fillStyle = col('text'); oc.beginPath(); oc.arc(p.x, p.y, p.r, 0, 6.283); oc.fill(); }
          oc.globalAlpha = 0.22 + fk * 0.3; oc.fillStyle = col('crust'); oc.beginPath(); oc.arc(d.x, d.y + d.r * 0.25, d.r, 0, 6.283); oc.fill();
          oc.globalAlpha = 0.35 + fk * 0.4; oc.fillStyle = col('text'); oc.beginPath(); oc.arc(d.x - d.r * 0.3, d.y - d.r * 0.35, d.r * 0.45, 0, 6.283); oc.fill(); }
        oc.globalAlpha = 1; oc.globalCompositeOperation = 'destination-in'; oc.drawImage(msk, 0, 0);
        ctx.globalAlpha = 1; ctx.drawImage(off, e.x || 0, e.y || 0);
        if (fk > 0 && fl.room) {   // the flash also washes faintly over the room
          ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = fk * fl.room;
          ctx.drawImage(glow(fl.color || 'lavender'), (e.x || 0) + w / 2 - IW * 0.6, (e.y || 0) + h / 2 - IH * 0.7, IW * 1.2, IH * 1.4);
          ctx.globalCompositeOperation = 'source-over'; }
      } };
    },
    // snow seen through a window, clipped to a mask image (white = glass) placed at x,y: flakes on a few depths,
    // near ones bigger, faster and swaying more, all drifting with a slow gusting wind
    // {mask, x, y, count, speed, size, sway, wind, color, alpha}
    snow(e) {
      const msk = Object.assign(new Image(), { src: e.mask });
      const off = document.createElement('canvas'), oc = off.getContext('2d');
      let w = 0, h = 0, fl = [];
      const sp = e.speed || 60, sz = e.size || 4, sw = e.sway || 18, wind = e.wind ?? 10;
      const mk = init => { const z = Math.random() ** 1.6;   // most flakes far away and small
        return { x: rnd(-60, w + 60), y: init ? rnd(-10, h) : rnd(-40, -5), z, ph: rnd(0, 6.3), fr: rnd(0.4, 1.1),
          v: sp * (0.35 + z * 0.9) * rnd(0.85, 1.15), r: sz * (0.35 + z * 0.9) * rnd(0.8, 1.2), a: 0.45 + z * 0.55 }; };
      return { add: false, draw(T, dt) {
        if (!msk.complete || !msk.naturalWidth) return;
        if (!w) { w = off.width = msk.naturalWidth; h = off.height = msk.naturalHeight; fl = Array.from({ length: e.count || 300 }, () => mk(true)); }
        const gust = wind * (0.6 + 0.4 * Math.sin(T * 0.13) + 0.25 * Math.sin(T * 0.37));
        oc.globalCompositeOperation = 'source-over'; oc.clearRect(0, 0, w, h); oc.fillStyle = col(e.color || 'text');
        for (let i = 0; i < fl.length; i++) { const f = fl[i];
          f.y += f.v * dt; f.x += (gust * (0.4 + f.z) + Math.cos(T * f.fr + f.ph) * sw * (0.3 + f.z) * f.fr) * dt;
          if (f.y > h + 10 || f.x > w + 80 || f.x < -80) { fl[i] = mk(false); continue; }
          oc.globalAlpha = f.a * (e.alpha || 0.7);
          oc.beginPath(); oc.arc(f.x, f.y, f.r, 0, 6.283); oc.fill();
          if (f.z > 0.5) { oc.globalAlpha *= 0.25; oc.beginPath(); oc.arc(f.x, f.y, f.r * 1.9, 0, 6.283); oc.fill(); } }   // soft halo on near flakes
        oc.globalAlpha = 1; oc.globalCompositeOperation = 'destination-in'; oc.drawImage(msk, 0, 0);
        ctx.globalAlpha = 1; ctx.drawImage(off, e.x || 0, e.y || 0);
      } };
    },
    // a cutout that slowly swells and settles, anchored at its bottom centre (a sleeping animal breathing)
    // {src, x, y, amount, speed}
    breathe(e) {
      const im = Object.assign(new Image(), { src: e.src });
      return { add: false, draw(T) { if (!im.complete || !im.naturalWidth) return;
        const w = im.naturalWidth, h = im.naturalHeight, k = 0.5 - 0.5 * Math.cos(T * (e.speed || 1.4));
        const sy = 1 + (e.amount || 0.012) * k, sx = 1 + (e.amount || 0.012) * 0.35 * k;
        ctx.globalAlpha = 1; ctx.drawImage(im, e.x + w * (1 - sx) / 2, e.y + h * (1 - sy), w * sx, h * sy); } };
    },
    // cut-out creatures that move (their spots in the background are retouched away)
    // items: {src, x, y, kind, ...}  x,y = where the cutout sat in the picture
    //   kind 'jelly': pulses (bell squeezes, then glides up) and drifts in a small loop  {rise, sway, period, glow, glowR}
    //   kind 'swim':  crosses the scene and wraps, fading out near fx0/fx1  {speed, dir, wave, flap, fx0, fx1}
    sprites(e) {
      const cache = {}, img = src => cache[src] || (cache[src] = Object.assign(new Image(), { src }));   // atlases load once
      const ss = e.items.map(s => ({ ...s, im: img(s.src), ph: s.ph ?? rnd(0, 6.3), px: s.x }));
      return { add: false, draw(T, dt) { for (const s of ss) {
        const im = s.im; if (!im.complete || !im.naturalWidth) continue;
        const w = im.naturalWidth, h = im.naturalHeight;
        if (s.kind === 'swim') {
          const dir = s.dir || -1; s.px += (s.speed || 12) * dir * dt;
          const lo = (s.fx0 ?? 0) - w, hi = (s.fx1 ?? IW);
          if (dir < 0 && s.px < lo) s.px = hi; if (dir > 0 && s.px > hi) s.px = lo;
          const cx = s.px + w / 2, edge = Math.min(cx - (s.fx0 ?? 0), (s.fx1 ?? IW) - cx) / 120;
          const a = Math.max(0, Math.min(1, edge)); if (a <= 0) continue;
          const y = s.y + Math.sin(T * 0.15 + s.ph) * (s.wave || 20);
          const f = 1 + Math.sin(T * (s.flap || 0.9) + s.ph) * 0.07;   // slow wing beat: the outline breathes vertically
          ctx.globalAlpha = a; ctx.drawImage(im, s.px, y + h * (1 - f) / 2, w, h * f);
          continue;
        }
        // jelly: each pulse squeezes the bell, the jelly jumps up a little and sinks back slowly
        const P = s.period || 3.2, t = (T + s.ph * P / 6.3) % P / P;
        const squeeze = t < 0.18 ? Math.sin(t / 0.18 * Math.PI) : 0;
        const lift = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
        const x = s.x + Math.sin(T * 0.21 + s.ph) * (s.sway || 14), y = s.y - lift * (s.rise || 10) + Math.sin(T * 0.13 + s.ph) * 12;
        const sx = 1 + squeeze * 0.06 - lift * 0.02, sy = 1 - squeeze * 0.05 + lift * 0.03;
        if (s.glow) { ctx.globalCompositeOperation = 'lighter';
          drawGlow(s.glow, x + w / 2, y + h * 0.22, (s.glowR || w * 0.9) * (1 + squeeze * 0.15), 0.18 + squeeze * 0.12);
          ctx.globalCompositeOperation = 'source-over'; }
        ctx.globalAlpha = 1; ctx.drawImage(im, x + w * (1 - sx) / 2, y, w * sx, h * sy);
      } } };
    },
    // a school of tiny fish wandering together  {x0,x1,y0,y1,count,size,colors,alpha,speed}
    school(e) {
      const fish = Array.from({ length: e.count || 12 }, () => ({ dx: rnd(-1, 1), dy: rnd(-1, 1), ph: rnd(0, 6.3), s: rnd(0.75, 1.2), c: col(pick(e.colors || ['text'])) }));
      const cx = (e.x0 + e.x1) / 2, cy = (e.y0 + e.y1) / 2, rx = (e.x1 - e.x0) / 2, ry = (e.y1 - e.y0) / 2, sp = e.speed || 0.05;
      const pos = T => [cx + Math.sin(T * sp) * rx + Math.sin(T * sp * 2.7) * rx * 0.15, cy + Math.sin(T * sp * 1.9 + 1) * ry];
      return { add: false, draw(T) {
        const [x, y] = pos(T), [x2] = pos(T + 0.5), dir = x2 >= x ? 1 : -1, sz = e.size || 9;
        ctx.globalAlpha = e.alpha || 0.7;
        for (const f of fish) {
          const fx = x + f.dx * (e.spread || 90) + Math.sin(T * 0.8 + f.ph) * 10, fy = y + f.dy * (e.spread || 90) * 0.4 + Math.sin(T * 1.1 + f.ph) * 5;
          const L = sz * f.s, tail = Math.sin(T * 9 + f.ph) * L * 0.18;
          ctx.fillStyle = f.c; ctx.beginPath(); ctx.ellipse(fx, fy, L, L * 0.36, 0, 0, 6.283); ctx.fill();
          ctx.beginPath(); ctx.moveTo(fx - dir * L * 0.8, fy); ctx.lineTo(fx - dir * L * 1.55, fy - L * 0.42 + tail); ctx.lineTo(fx - dir * L * 1.55, fy + L * 0.42 + tail); ctx.fill();
        } } };
    },
    // bubbles rising from points, wobbling, popping before the surface  {sources:[[x,y]], every:[min,max], top, size, color, alpha}
    bubbles(e) {
      const ev = e.every || [0.6, 2.5], bs = []; const next = e.sources.map(() => rnd(0, ev[1]));
      return { add: false, draw(T, dt) {
        e.sources.forEach(([x, y], i) => { if (T > next[i]) { next[i] = T + rnd(ev[0], ev[1]);
          const n = Math.random() < 0.3 ? 3 : 1; for (let k = 0; k < n; k++) bs.push({ x: x + rnd(-6, 6), y: y + k * 14, r: rnd(0.4, 1) * (e.size || 6), v: rnd(45, 80), ph: rnd(0, 6.3) }); } });
        ctx.strokeStyle = col(e.color || 'sky'); ctx.fillStyle = col('white');
        for (let i = bs.length - 1; i >= 0; i--) { const b = bs[i]; b.y -= b.v * dt; b.v += dt * 6;
          if (b.y < (e.top ?? 200)) { bs.splice(i, 1); continue; }
          const x = b.x + Math.sin(T * 3 + b.ph) * 3 * (b.r / 4), fade = Math.min(1, (b.y - (e.top ?? 200)) / 150);
          ctx.globalAlpha = (e.alpha || 0.5) * fade; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(x, b.y, b.r, 0, 6.283); ctx.stroke();
          ctx.globalAlpha *= 0.9; ctx.beginPath(); ctx.arc(x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.28, 0, 6.283); ctx.fill(); }
      } };
    },
    // slanted light shafts from the surface, slowly brightening, fading and swaying
    // {items:[{x0,w0,x1,w1,y0,y1,color,alpha,speed}]}  x0/w0 = centre and width at the top, x1/w1 at the bottom
    rays(e) {
      const rs = e.items.map(r => ({ ...r, ph: rnd(0, 6.3) }));
      return { add: true, draw(T) { for (const r of rs) {
        const sw = Math.sin(T * 0.11 + r.ph) * (r.sway ?? 30), k = 0.55 + 0.45 * Math.sin(T * (r.speed || 0.3) + r.ph);
        const g = ctx.createLinearGradient(0, r.y0, 0, r.y1), hx = col(r.color || 'sky');
        g.addColorStop(0, hx + 'ff'); g.addColorStop(0.5, hx + '55'); g.addColorStop(1, hx + '00');
        ctx.globalAlpha = k * (r.alpha || 0.12); ctx.fillStyle = g; ctx.beginPath();
        ctx.moveTo(r.x0 - r.w0 / 2 + sw, r.y0); ctx.lineTo(r.x0 + r.w0 / 2 + sw, r.y0);
        ctx.lineTo(r.x1 + r.w1 / 2 + sw * 2, r.y1); ctx.lineTo(r.x1 - r.w1 / 2 + sw * 2, r.y1); ctx.fill();
      } } };
    },
    // sparks rising from a fire, or spores from a mushroom: they wobble up, change colour as they rise and wink out
    // {x, y, spread, rate, rise, size, alpha, colors (in the order they change), life:[min,max], twinkle}
    embers(e) {
      const ps = [], cols = e.colors || ['yellow', 'peach', 'red'], lf = e.life || [1.2, 3.2];
      return { add: true, draw(T, dt) {
        if (Math.random() < dt * (e.rate || 6)) ps.push({ x: e.x + rnd(-1, 1) * (e.spread || 14), y: e.y, vy: -rnd(0.6, 1.2) * (e.rise || 70),
          vx: rnd(-10, 10), ph: rnd(0, 6.3), life: 0, max: rnd(lf[0], lf[1]), s: rnd(0.6, 1.2) * (e.size || 5) });
        for (let i = ps.length - 1; i >= 0; i--) { const p = ps[i]; p.life += dt; const k = p.life / p.max;
          if (k >= 1) { ps.splice(i, 1); continue; }
          p.vy *= 1 - dt * 0.4; p.x += (p.vx + Math.sin(T * 5 + p.ph) * 18) * dt; p.y += p.vy * dt;
          const c = cols[Math.min(cols.length - 1, Math.floor(k * cols.length))];
          const a = Math.min(1, k * 6) * (1 - k) * (0.6 + 0.4 * Math.sin(T * (e.twinkle || 20) + p.ph)) * (e.alpha || 0.9);
          drawGlow(c, p.x, p.y, p.s * (1 - k * 0.5), a); drawGlow('white', p.x, p.y, p.s * 0.3, a * 0.7); }
      } };
    },
    // now and then a bat (or a small group) flutters across, on an unsteady path  {every:[min,max], y0, y1, speed, size, color, alpha}
    flyby(e) {
      const ev = e.every || [20, 50]; let next = rnd(4, ev[1]); const live = [];
      return { add: false, draw(T, dt) {
        if (T > next) { next = T + rnd(ev[0], ev[1]); const dir = Math.random() < 0.5 ? 1 : -1, y = rnd(e.y0, e.y1), n = 1 + (Math.random() * 3 | 0);
          for (let i = 0; i < n; i++) live.push({ x: dir > 0 ? -60 - i * rnd(40, 90) : IW + 60 + i * rnd(40, 90), y: y + rnd(-40, 40), dir,
            v: rnd(0.8, 1.2) * (e.speed || 160), ph: rnd(0, 6.3), fr: rnd(13, 18), s: rnd(0.8, 1.2) * (e.size || 1) }); }
        ctx.fillStyle = col(e.color || 'crust'); ctx.globalAlpha = e.alpha || 0.85;
        for (let i = live.length - 1; i >= 0; i--) { const b = live[i];
          b.x += b.v * b.dir * dt * (1 + 0.35 * Math.sin(T * 2.3 + b.ph));
          const x = b.x, y = b.y + Math.sin(T * 3.1 + b.ph) * 14 + Math.sin(T * 7.7 + b.ph) * 4;
          if (x < -400 || x > IW + 400) { live.splice(i, 1); continue; }
          const f = Math.sin(T * b.fr + b.ph), s = b.s, span = 10 * s, tip = -f * 6 * s;
          ctx.beginPath();
          for (const d of [-1, 1]) { ctx.moveTo(x, y - 1.5 * s);
            ctx.quadraticCurveTo(x + d * span * 0.5, y - 3 * s + tip * 0.6, x + d * span, y + tip);
            ctx.lineTo(x + d * span * 0.72, y + 1.5 * s + tip * 0.6); ctx.lineTo(x + d * span * 0.5, y + 0.6 * s + tip * 0.35);
            ctx.lineTo(x + d * span * 0.25, y + 2 * s + tip * 0.15); ctx.lineTo(x, y + 2.5 * s); }
          ctx.fill(); ctx.beginPath(); ctx.ellipse(x, y + 0.5 * s, 1.6 * s, 3 * s, 0, 0, 6.283); ctx.fill(); }
      } };
    },
    // leaves letting go of a tree one by one and tumbling down: they sway, turn over and fade out after `fall` px
    // {x0,x1,y0,y1 (where they start), fall, count, every:[min,max] (pause before a leaf starts again), speed, sway,
    //  drift, size, colors, alpha, clip:[x0,y0,x1,y1]}
    leaves(e) {
      const ev = e.every || [1, 6];
      const mk = init => ({ x: rnd(e.x0, e.x1), y: rnd(e.y0, e.y1), f: 0, d: rnd(0.6, 1) * (e.fall || 300), v: rnd(0.7, 1.3) * (e.speed || 24),
        ph: rnd(0, 6.3), rot: rnd(0, 6.3), vr: rnd(-1.6, 1.6), fl: rnd(1.5, 3), s: rnd(0.7, 1.2) * (e.size || 6),
        c: col(pick(e.colors || ['red', 'peach', 'maroon'])), wait: init ? rnd(0, ev[1] * 2) : rnd(ev[0], ev[1]) });
      const ls = Array.from({ length: e.count || 6 }, () => mk(true));
      return { add: false, draw(T, dt) {
        if (e.clip) { const [x0, y0, x1, y1] = e.clip; ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip(); }
        for (let i = 0; i < ls.length; i++) { const l = ls[i];
          if (l.wait > 0) { l.wait -= dt; continue; }
          l.f += l.v * dt; if (l.f > l.d) { ls[i] = mk(false); continue; }
          const k = l.f / l.d, a = Math.min(1, k * 8) * Math.min(1, (1 - k) * 4) * (e.alpha || 0.9);
          const x = l.x + Math.sin(T * 0.9 + l.ph) * (e.sway || 22) * Math.min(1, k * 4) + (e.drift || 8) * l.f / l.v;
          const y = l.y + l.f, flip = Math.cos(T * l.fl + l.ph);
          ctx.save(); ctx.translate(x, y); ctx.rotate(l.rot + T * l.vr); ctx.globalAlpha = a; ctx.fillStyle = l.c;
          ctx.beginPath(); ctx.ellipse(0, 0, l.s, Math.max(0.15, Math.abs(flip)) * l.s * 0.6, 0, 0, 6.283); ctx.fill();
          ctx.restore(); }
        if (e.clip) ctx.restore(); } };
    },
    // fireflies / floating motes  {x0,x1,y0,y1,count,colors}
    motes(e) {
      const ax = e.ax || [20, 60], ay = e.ay || [8, 30], sz = e.sizes || [8, 18];
      const ms = Array.from({ length: e.count || 20 }, () => ({ x: rnd(e.x0, e.x1), y: rnd(e.y0, e.y1), ph: rnd(0, 6.28), sp: rnd(0.15, 0.4),
        ax: rnd(ax[0], ax[1]), ay: rnd(ay[0], ay[1]), bl: rnd(0.4, 1.2), bp: rnd(0, 6.28), s: rnd(sz[0], sz[1]) * (e.size || 1), c: pick(e.colors || ['yellow']) }));
      return { add: true, draw(T) { for (const m of ms) { const b = Math.max(0, Math.sin(T * m.bl + m.bp));
        const x = m.x + Math.sin(T * m.sp + m.ph) * m.ax + Math.sin(T * m.sp * 2.3) * 8, y = m.y + Math.cos(T * m.sp * 1.3 + m.ph) * m.ay;
        drawGlow(m.c, x, y, m.s, 0.1 + b * (e.alpha || 0.75));
        if (e.core) drawGlow('white', x, y, e.coreR || 3, b * 0.9); } } };   // bright core, like the Mocha Forest fireflies
    },
  };

  // layers: 'back' = under the foreground cutout, 'sky' = clipped to scene.skyMask (white = open sky), else front
  const back = [], front = [], skyFx = [];
  for (const e of S.effects || []) { const f = make[e.type] && make[e.type](e);
    if (f) { const l = e.layer || f.layer; (l === 'sky' ? skyFx : l === 'back' ? back : front).push(f); } }
  let fg = null, skyMsk = null;
  const skyCv = document.createElement('canvas'), skyCtx = skyCv.getContext('2d');

  // ------------------------------------------------------------------ loop
  let last = performance.now(), acc = 0, T = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const step = 1000 / cfg.fps; acc += now - last; last = now;
    if (acc < step || cfg.paused) return;
    const dt = Math.min(acc, 100) / 1000 * cfg.speed; acc %= step; T += dt;

    if (glOK && gl.isContextLost()) { lost(); recover(); }
    if (glOK) drawGL(T);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, fx.width, fx.height);
    if (!glOK && baseImg) { ctx.setTransform(sc, 0, 0, sc, ox, oy); ctx.drawImage(baseImg, 0, 0, IW, IH); }
    ctx.setTransform(sc, 0, 0, sc, ox, oy);
    for (const f of back) { ctx.globalCompositeOperation = f.add ? 'lighter' : 'source-over'; f.draw(T, dt); }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    if (fg && back.length) ctx.drawImage(fg, 0, S.foreground.y || 0);
    if (skyMsk && skyFx.length) {   // stars, bats... drawn on their own canvas, then cut to the open sky
      const main = ctx, y0 = S.skyMask.y || 0;
      if (skyCv.width !== skyMsk.naturalWidth) { skyCv.width = skyMsk.naturalWidth; skyCv.height = skyMsk.naturalHeight; }
      ctx = skyCtx; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, skyCv.width, skyCv.height);
      ctx.setTransform(1, 0, 0, 1, 0, -y0);
      for (const f of skyFx) { ctx.globalCompositeOperation = f.add ? 'lighter' : 'source-over'; f.draw(T, dt); }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(skyMsk, 0, 0);
      ctx = main; ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.drawImage(skyCv, 0, y0);
    }
    for (const f of front) { ctx.globalCompositeOperation = f.add ? 'lighter' : 'source-over'; f.draw(T, dt); }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }

  (async () => {
    // Scenes without a mask need no WebGL: the picture is drawn into the same 2D canvas as the effects,
    // so additive glows blend straight onto the image (this is how Mocha Forest always rendered).
    if (S.mask) { try { await initGL(); } catch (err) { console.error('WebGL failed, falling back to 2D', err); } }
    if (!baseImg) baseImg = await load(S.background || 'background.jpg');
    if (S.foreground) fg = await load(S.foreground.src).catch(() => null);
    if (S.skyMask) skyMsk = await load(S.skyMask.src).catch(() => null);
    requestAnimationFrame(frame);
  })();

  // Wallpaper Engine-style property hook (optional)
  window.wallpaperPropertyListener = { applyGeneralProperties(p) { if (p.fps) cfg.fps = Math.max(10, p.fps); } };
})();
