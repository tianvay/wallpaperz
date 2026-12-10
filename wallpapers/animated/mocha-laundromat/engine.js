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
    subtext0:'#a6adc8', overlay2:'#9399b2', overlay1:'#7f849c', overlay0:'#6c7086', surface2:'#585b70', surface1:'#45475a', surface0:'#313244', base:'#1e1e2e', mantle:'#181825', crust:'#11111b', white:'#ffffff' };
  const col = c => P[c] || c;
  const rgb = c => { const h = col(c).slice(1); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[(Math.random() * a.length) | 0];
  const cfg = { fps: 30, paused: false, speed: 1 };
  let surge = 0;   // set by a sigil while its convergence flares (0..1); streams and the vortex brighten with it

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
    // e.stutter: one shared burst of drop-outs for all items (a neon tube or fluorescent lamp), every e.stutter=[min,max] s
    glows(e) {
      const gs = e.items.map(g => ({ ...g, ph: g.ph ?? rnd(0, 6.3), st: rnd(6, 18) }));
      const se = e.stutter; let sst = se ? rnd(se[0] * 0.3, se[1]) : Infinity;
      return { add: true, draw(T) {
        let sk = 1;
        if (se) { if (T > sst + 1.2) sst = T + rnd(se[0], se[1]);
          if (T > sst) sk = [1, 0.15, 0.8, 0.05, 0.9, 0.3, 1, 0.6, 1][Math.floor((T - sst) / 0.13) % 9]; }
        for (const g of gs) {
        let k;
        if (g.blink) { const p = ((T * (g.speed || 1) + g.ph) % 2.2); k = p < 0.12 ? 1 : p < 0.24 ? 0.35 : 0; }
        else k = 0.75 + 0.25 * Math.sin(T * (g.speed || 1) + g.ph)   // smooth candle-like flicker, no per-frame jitter
          + (g.flicker ? g.flicker * (0.5 * Math.sin(T * 7.3 + g.ph) + 0.3 * Math.sin(T * 12.9 + g.ph * 2.1) + 0.2 * Math.sin(T * 3.1 + g.ph * 0.7)) : 0);
        if (g.stutter) {   // old bulb: every 6-18 s a short burst of drop-outs
          if (T > g.st + 0.9) g.st = T + rnd(6, 18);
          if (T > g.st) k *= [1, 0.2, 0.9, 0.1, 1, 0.4, 1][Math.floor((T - g.st) / 0.13) % 7];
        }
        if (g.surge) k *= 1 + surge * g.surge;   // lights that flare with a sigil's convergence
        k *= sk;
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
    // a house that is "drafted" anew every day: between the hours `start` and `end` rooms from `catalog` are added one
    // by one, each with its own doors, on a small floor plan (cols x rows cells). A drafted room lights some of the
    // house's windows. At midnight everything goes dark again. The plan's panel also shows the time, the date, the
    // day of the year and the week, the room drafted last and the next appointments.
    // {src (lights-off image), rooms:[[[x,y,w,h],...],...] (window groups), start, end, plan:{x,y,cell,cols,rows},
    //  catalog:[[name, colour, shape D|I|L|T|X],...], ical (parser script)}
    // The time comes from the system clock on every draw; test with ?t=2026-12-06T15:00, ?speed=600 and ?demo=1.
    draft(e) {
      const qs = new URLSearchParams(location.search), SPEED = +qs.get('speed') || 1;
      const T0 = qs.has('t') ? +new Date(qs.get('t')) : Date.now(), R0 = performance.now();
      const TEST = qs.has('t') || SPEED != 1, now = () => TEST ? T0 + (performance.now() - R0) * SPEED : Date.now();
      const img = Object.assign(new Image(), { src: e.src });
      const P_ = e.plan || {}, cols = P_.cols || 5, rows = P_.rows || 9, N = cols * rows, cell = P_.cell || 44;
      const h0 = (e.start ?? 8) * 3600e3, h1 = (e.end ?? 21) * 3600e3, DRAW = 2500;
      const dayKey = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
      // doors are a bit mask: 1 = north, 2 = east, 4 = south, 8 = west; a room may be turned in quarter steps
      const DIR = [[0, -1], [1, 0], [0, 1], [-1, 0]], opp = k => (k + 2) % 4, turn = m => ((m << 1) & 15) | (m >> 3);
      const bits = m => (m & 1) + (m >> 1 & 1) + (m >> 2 & 1) + (m >> 3 & 1);
      const SHAPE = { D: 1, I: 5, L: 3, T: 7, X: 15 };   // dead end, straight, corner, three doors, four doors
      const id = (c, w) => w * cols + c, entry = id(cols >> 1, rows - 1), last = id(cols >> 1, 0);
      const step = (a, k) => { const c = a % cols + DIR[k][0], w = (a / cols | 0) + DIR[k][1]; return c >= 0 && c < cols && w >= 0 && w < rows ? id(c, w) : -1; };
      let day = null;   // the plan of the current date: rebuilt when the date or today's appointments change
      // The day is a walk through the house, drafted room by room the way a house is drafted from floor plans: every
      // room is one of the catalogue's rooms with its own doors, turned so that a door meets the room it is drafted
      // from. Doors may end at a wall, and cells may stay empty. The entrance (bottom centre) and the last room (top
      // centre) are there from the start with their doors. Each of today's appointments has a room of its own,
      // dashed until the route arrives there exactly when the appointment begins; the last room is reached at the
      // end of the day. Where time allows, side rooms are drafted from doors that are still open.
      function plan(d, todays, sig) {
        const mid = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        let s = dayKey(d) * 2654435761 >>> 0;
        const r = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
        const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = r() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
        const STEP = (h1 - h0) / (N - 2), stock = shuffle((e.catalog || [['Room', 'blue', 'X']]).slice());
        const doors = { [entry]: 1 | 2 | 8, [last]: 2 | 4 | 8 }, room = { [entry]: ['Entrance Hall', 'blue'], [last]: ['Antechamber', 'blue'] };
        const order = [entry], at = [-1], done = new Set(order), numOf = {};
        const pool = shuffle(Array.from({ length: N }, (_, i) => i).filter(a => a !== entry && a !== last && a !== entry - cols));
        const goals = todays.slice(0, 6).map((v, i) => ({ cell: pool[i], ms: v.start - mid, n: i + 1, key: evKey(v) }));
        const held = new Set(goals.map(g => g.cell));
        // 1. the route: from the entrance to each appointment's room in turn and then to the last room. It fixes which
        //    doors every room on the way must have.
        const need = {}, legs = []; let pos = entry;
        const route = (goal, block) => { const prev = { [pos]: null }, q = [pos];
          for (let i = 0; i < q.length && q[i] !== goal; i++) { const a = q[i];
            for (const k of shuffle([0, 1, 2, 3])) { const b = step(a, k);
              if (b < 0 || b in prev || (b === last && goal !== last) || (block && held.has(b) && b !== goal)) continue;
              if ((a in doors && !(doors[a] >> k & 1)) || (b in doors && !(doors[b] >> opp(k) & 1))) continue;   // the two fixed rooms
              prev[b] = [a, k]; q.push(b); } }
          if (!(goal in prev)) return null;
          const p = []; for (let b = goal; prev[b]; b = prev[b][0]) p.unshift([b, ...prev[b]]); return p; };
        for (const g of [...goals, { cell: last, ms: 0 }]) {
          const p = route(g.cell, true) || route(g.cell, false) || [];
          for (const [b, a, k] of p) { need[a] |= 1 << k; need[b] |= 1 << opp(k); }
          held.delete(g.cell); legs.push([g, p]); if (p.length) pos = g.cell;
        }
        // 2. drafting. A room for a cell: the first one in today's shuffled stock that can be turned to have the doors
        //    needed, turned so that as few doors as possible end at the outer wall or at a room without a door there.
        //    While only few doors are open, a side room is never a dead end, so the house keeps growing.
        const draftRoom = (a, must, spare, least = 1) => {
          const bad = m => { let n = 0; for (let k = 0; k < 4; k++) if (m >> k & 1) { const b = step(a, k); if (b < 0 || (b in doors && !(doors[b] >> opp(k) & 1))) n++; } return n; };
          for (const lim of [spare, 4]) for (let i = 0; i < stock.length; i++) { let m = SHAPE[stock[i][2]] || 1, best = 0, score = 99;
            if (bits(m) > bits(must) + lim || (lim < 4 || spare === 4) && bits(m) < least) continue;
            for (let q = 0; q < 4; q++, m = turn(m)) if ((m & must) === must) { const sc = bad(m) + r() * 0.5; if (sc < score) { score = sc; best = m; } }
            if (!best) continue;
            doors[a] = best; room[a] = stock.splice(i, 1)[0]; return; }
          doors[a] = must; room[a] = ['Room', 'blue'];
        };
        let clock = h0;
        for (const [g, p] of legs) {
          const fresh = p.map(x => x[0]).filter(a => !done.has(a)), ms = g.cell === last ? Math.min(Math.max(h1, clock + 30 * 60e3), 864e5 - 60e3) : g.ms;
          if (g.n) numOf[g.cell] = g.n;
          if (!fresh.length) continue;
          const t0 = Math.max(0, Math.min(clock, ms - fresh.length * 120e3)), seq = [];
          let extra = Math.max(0, Math.round((ms - t0) / STEP) - fresh.length), pi = 0;
          const add = (a, must, least) => { if (a !== last) draftRoom(a, must, a in need ? 2 : 4, least); seq.push(a); done.add(a); };
          while (pi < fresh.length - 1 || extra > 0) {
            if (extra > 0 && r() * (fresh.length - 1 - pi + extra) < extra) {   // a side room behind any door that is still open
              const opts = []; for (const a of done) for (let k = 0; k < 4; k++) if (doors[a] >> k & 1) { const b = step(a, k);
                if (b >= 0 && b !== last && !done.has(b) && !(b in need)) opts.push([b, 1 << opp(k)]); }
              if (!opts.length) { extra = 0; continue; }
              add(...opts[r() * opts.length | 0], opts.length < 5 ? 2 : 1); extra--;
            } else if (pi < fresh.length - 1) { add(fresh[pi], need[fresh[pi]]); pi++; } else extra = 0;
          }
          add(fresh[fresh.length - 1], need[fresh[fresh.length - 1]]);
          seq.forEach((a, j) => { order.push(a); at.push(t0 + (ms - t0) * (j + 1) / seq.length); });
          clock = Math.max(clock, ms);
        }
        // each group of windows belongs to one of the day's rooms (never the entrance)
        const slots = shuffle(e.rooms.map((_, i) => 1 + Math.floor(i * (order.length - 1) / e.rooms.length)));
        const n = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5);   // day of the year
        const u = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); u.setUTCDate(u.getUTCDate() + 4 - (u.getUTCDay() || 7));
        const week = Math.ceil(((u - Date.UTC(u.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);                                          // ISO week
        const evNum = {}; for (const g of goals) evNum[g.key] = g.n;
        return { key: dayKey(d), sig, mid, order, at, doors, room, goals, numOf, evNum, lit: slots.map(k => at[Math.min(k, at.length - 1)] ?? 0), n, week };
      }
      // appointments (optional, {ical: 'ical.js'}): the app hands over the user's iCal calendars on request, see README
      // "Calendars…". Today's timed appointments each get a numbered room, drafted exactly when they begin.
      const evKey = v => +v.start + '|' + v.summary;
      let EV = null, evAt = -1, next = [];
      const setCal = list => { EV = list && list.length && window.ICAL ? list.flatMap((txt, i) => window.ICAL.parseICS(txt, i)) : null; evAt = -1; };
      if (e.ical) { const sc_ = document.createElement('script'); sc_.src = e.ical;
        sc_.onload = () => {
          if (qs.has('demo')) { const p2 = v => String(v).padStart(2, '0'), b = new Date(T0), D = k => { const x = new Date(b.getFullYear(), b.getMonth(), b.getDate() + k); return '' + x.getFullYear() + p2(x.getMonth() + 1) + p2(x.getDate()); };
            const ev = (id_, a, z, s) => `BEGIN:VEVENT\nUID:${id_}\nDTSTART:${a}\nDTEND:${z}\nSUMMARY:${s}\nEND:VEVENT\n`;
            setCal(['BEGIN:VCALENDAR\n' + ev('a', D(0) + 'T100000', D(0) + 'T110000', 'Standup') + ev('b', D(0) + 'T150000', D(0) + 'T163000', 'Kaffee mit Lena') +
              ev('c', D(0) + 'T193000', D(0) + 'T210000', 'Chorprobe im Gemeindehaus') + ev('d', D(1) + 'T091500', D(1) + 'T100000', 'Zahnarzt') + 'END:VCALENDAR']); }
          else if (window.chrome && chrome.webview) {
            chrome.webview.addEventListener('message', m => { try { const o = JSON.parse(m.data); if (o && o.type == 'calendar') setCal(o.calendars); } catch (_) {} });
            const ask = () => chrome.webview.postMessage('mocha:calendar'); ask(); setInterval(ask, 15 * 60e3); } };
        document.head.appendChild(sc_); }
      // refreshed once a minute: today's appointments (a new day or a changed appointment redraws the plan) and the next ones
      function events(t, d) {
        if (day && day.key === dayKey(d) && Math.floor(t / 60e3) === evAt) return;
        evAt = Math.floor(t / 60e3);
        const mid = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const todays = EV ? window.ICAL.expand(EV, new Date(mid), new Date(mid + 864e5)).filter(v => !v.allDay && v.start >= mid) : [];
        const sig = todays.map(evKey).join('\n');
        if (!day || day.key !== dayKey(d) || day.sig !== sig) day = plan(d, todays, sig);
        next = !EV ? [] : window.ICAL.expand(EV, new Date(t), new Date(t + 7 * 864e5)).filter(v => v.end > t || +v.end === +v.start).slice(0, 3)
          .map(v => ({ ...v, num: day.evNum[evKey(v)], today: dayKey(v.start) === day.key || v.start < day.mid }));
      }
      const ease = k => k * k * (3 - 2 * k);
      return { add: false, draw() {
        const t = now(), d = new Date(t);
        events(t, d);
        const ms = t - day.mid;
        // windows of rooms that are not drafted yet show the lights-off patch
        if (img.complete && img.naturalWidth) for (let i = 0; i < e.rooms.length; i++) {
          const dark = 1 - ease(Math.max(0, Math.min(1, (ms - day.lit[i]) / DRAW)));
          if (dark <= 0.01) continue;
          ctx.globalAlpha = dark;
          for (const [x, y, w, h] of e.rooms[i]) ctx.drawImage(img, x, y, w, h, x, y, w, h);
        }
        if (!e.plan) return;
        // the floor plan
        const X = P_.x, Y = P_.y, Wd = cols * cell, Hd = rows * cell, line = col('text'), blue = col('blue'), mark = col('rosewater');
        ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(17,17,27,0.7)'; ctx.strokeStyle = blue; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.rect(X - 18, Y - 128, Wd + 36, Hd + 174 + (next.length ? 10 + next.length * 28 : 0)); ctx.fill(); ctx.globalAlpha = 0.5; ctx.stroke();
        ctx.fillStyle = blue; ctx.globalAlpha = 0.28;
        for (let c = 0; c <= cols; c++) for (let w = 0; w <= rows; w++) ctx.fillRect(X + c * cell - 1.5, Y + w * cell - 1.5, 3, 3);
        const G = 3, S = cell - 2 * G, box = a => [X + (a % cols) * cell + G, Y + (a / cols | 0) * cell + G];
        const prog = {}; let newest = 0;
        for (let k = 0; k < day.order.length; k++) { const p = k ? Math.max(0, Math.min(1, (ms - day.at[k]) / DRAW)) : 1;
          if (p > 0) { prog[day.order[k]] = p; if (day.at[k] >= day.at[newest]) newest = k; } }
        const badge = (cx, cy, n, solid) => { ctx.beginPath(); ctx.arc(cx, cy, 9, 0, 6.283);
          if (solid) { ctx.fillStyle = mark; ctx.fill(); ctx.fillStyle = col('crust'); } else { ctx.strokeStyle = mark; ctx.lineWidth = 1.5; ctx.stroke(); ctx.fillStyle = mark; }
          ctx.font = '700 13px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(n, cx, cy + 1); };
        // a door: an opening in the room's wall; where the room next door has a door there too, the two are joined
        const door = (a, k, alpha) => { const [x, y] = box(a), cx = x + S / 2 + DIR[k][0] * S / 2, cy = y + S / 2 + DIR[k][1] * S / 2, h = k % 2 === 0;
          const b = step(a, k), joined = b >= 0 && (b in prog || b === last) && (day.doors[b] >> opp(k) & 1);
          ctx.globalAlpha = alpha; ctx.fillStyle = col('crust'); ctx.fillRect(cx - (h ? 5 : 2), cy - (h ? 2 : 5), h ? 10 : 4, h ? 4 : 10);
          if (joined) { const jx = cx + DIR[k][0] * G, jy = cy + DIR[k][1] * G; ctx.fillStyle = line;
            ctx.fillRect(jx - (h ? 6.5 : G), jy - (h ? G : 6.5), h ? 1.5 : 2 * G, h ? 2 * G : 1.5); ctx.fillRect(jx + (h ? 5 : -G), jy + (h ? -G : 5), h ? 1.5 : 2 * G, h ? 2 * G : 1.5); } };
        // what is known from the morning on: the last room with its doors, and where the appointments' rooms will be
        if (!(last in prog)) { const [x, y] = box(last); ctx.globalAlpha = 0.5; ctx.strokeStyle = line; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, S, S);
          for (let k = 0; k < 4; k++) if (day.doors[last] >> k & 1) door(last, k, 0.9); }
        for (const g of day.goals) { if (g.cell in prog) continue; const [x, y] = box(g.cell);
          ctx.globalAlpha = 0.85; ctx.strokeStyle = mark; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]); ctx.strokeRect(x + 1, y + 1, S - 2, S - 2); ctx.setLineDash([]);
          badge(x + S / 2, y + S / 2, g.n, false); }
        for (const a in prog) { const p = prog[a], [x, y] = box(+a), rm = day.room[a] || ['', 'blue'];
          ctx.globalAlpha = 0.42 * ease(p); ctx.fillStyle = col(rm[1]); ctx.fillRect(x, y, S, S);
          ctx.globalAlpha = 0.9; ctx.strokeStyle = line; ctx.lineWidth = 2; ctx.setLineDash([4 * S * p, 4 * S]); ctx.strokeRect(x, y, S, S); ctx.setLineDash([]);
          if (p > 0.6) for (let k = 0; k < 4; k++) if (day.doors[a] >> k & 1) door(+a, k, (p - 0.6) / 0.4);
          if (day.numOf[a] && p >= 1) { ctx.globalAlpha = 1; badge(x + S / 2, y + S / 2, day.numOf[a], true); } }
        const cur = day.order[newest];
        { const [x, y] = box(cur);   // the room drafted last: where the day stands
          ctx.globalAlpha = 0.5 + 0.4 * Math.sin(t / 500); ctx.strokeStyle = col('yellow'); ctx.lineWidth = 2; ctx.strokeRect(x - 2.5, y - 2.5, S + 5, S + 5); }
        ctx.globalAlpha = 0.9; ctx.fillStyle = line; ctx.textBaseline = 'middle';
        const p2 = v => String(v).padStart(2, '0'), hm = v => p2(v.getHours()) + ':' + p2(v.getMinutes()), de = /^de/i.test(navigator.language);
        const fit = (s, w) => { if (ctx.measureText(s).width <= w) return s; while (s.length > 1 && ctx.measureText(s + '…').width > w) s = s.slice(0, -1); return s.trimEnd() + '…'; };
        ctx.textAlign = 'left'; ctx.font = '600 46px Georgia, serif'; ctx.fillText(hm(d), X - 2, Y - 92);
        ctx.textAlign = 'right'; ctx.font = '600 15px Georgia, serif'; ctx.globalAlpha = 0.7;
        ctx.fillText('DAY ' + day.n, X + Wd, Y - 102); ctx.fillText((de ? 'KW ' : 'WK ') + day.week, X + Wd, Y - 82);
        ctx.textAlign = 'left'; ctx.font = 'italic 18px Georgia, serif'; ctx.globalAlpha = 0.85;
        ctx.fillText(fit(d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), Wd), X, Y - 48);
        ctx.globalAlpha = 0.35; ctx.fillRect(X, Y - 26, Wd, 1);
        // the room drafted last, by name and in its colour
        { const rm = day.room[cur] || ['', 'blue']; ctx.globalAlpha = 0.9; ctx.fillStyle = col(rm[1]); ctx.fillRect(X, Y + Hd + 18, 11, 11);
          ctx.fillStyle = line; ctx.font = 'italic 17px Georgia, serif'; ctx.textAlign = 'left'; ctx.fillText(fit(rm[0], Wd - 20), X + 20, Y + Hd + 24); }
        // the next appointments: a number for the ones that have a room today
        next.forEach((v, i) => { const y = Y + Hd + 66 + i * 28;
          ctx.globalAlpha = 0.9; if (v.num) badge(X + 6, y, v.num, v.start <= t); else { ctx.strokeStyle = col('overlay1'); ctx.lineWidth = 1.5; ctx.strokeRect(X + 1.25, y - 4.75, 9.5, 9.5); }
          const when = (v.today ? '' : v.start.toLocaleDateString(undefined, { weekday: 'short' }).replace('.', '') + ' ') + (v.allDay ? '' : hm(v.start) + ' ');
          ctx.font = '16px Georgia, serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillStyle = line; ctx.globalAlpha = v.start <= t ? 0.6 : 0.9; ctx.fillText(fit(when + v.summary, Wd - 22), X + 22, y); });
        if (next.length) { ctx.globalAlpha = 0.35; ctx.fillStyle = line; ctx.fillRect(X, Y + Hd + 44, Wd, 1); }
      } };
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
    // magic flowing along curves: motes drift from one end of a cubic curve to the other, swelling and ebbing in waves
    // {items:[{pts:[[x,y]x4], colors, count, speed (s per trip), width (sideways spread), size, alpha, dark (a dark mote
    //  drawn over its glow, e.g. for black mana), ph}]}
    streams(e) {
      const bz = (p, t) => { const u = 1 - t; return [0, 1].map(i => u * u * u * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t * t * t * p[3][i]); };
      const ss = e.items.map(s => { const n = s.count || 40, ph = s.ph ?? rnd(0, 6.3);
        return { ...s, ph, ms: Array.from({ length: n }, () => ({ t: Math.random(), o: rnd(-1, 1), w: rnd(0.6, 1.4), q: rnd(0, 6.3), c: pick(s.colors || ['mauve']), s: rnd(0.6, 1.3) })) }; });
      return { add: true, draw(T, dt) { for (const s of ss) {
        const dur = s.speed || 9, wd = s.width || 10, sz = s.size || 7, p = s.pts;
        if (s.ribbon) {   // a faint band of light along the whole path, under the motes, breathing slowly
          ctx.strokeStyle = col(s.colors[0]); ctx.lineCap = 'round';
          for (const [lw, al] of [[s.ribbon * 2.4, 0.06], [s.ribbon, 0.12], [s.ribbon * 0.3, 0.2]]) {
            ctx.lineWidth = lw; ctx.globalAlpha = al * (s.alpha ?? 0.6) * (0.7 + 0.3 * Math.sin(T * 0.8 + s.ph));
            ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); ctx.bezierCurveTo(p[1][0], p[1][1], p[2][0], p[2][1], p[3][0], p[3][1]); ctx.stroke(); } }
        for (const m of s.ms) { m.t += dt / dur * m.w; if (m.t > 1) { m.t -= 1; m.o = rnd(-1, 1); }
          const [x0, y0] = bz(s.pts, m.t), [x1, y1] = bz(s.pts, Math.min(1, m.t + 0.01)), L = Math.hypot(x1 - x0, y1 - y0) || 1;
          const off = (m.o + 0.35 * Math.sin(T * 1.3 + m.q)) * wd * Math.sin(m.t * Math.PI);
          const x = x0 - (y1 - y0) / L * off, y = y0 + (x1 - x0) / L * off;
          const surge = 0.55 + 0.45 * Math.sin(m.t * 9 - T * 2.2 + s.ph);   // bright pulses travelling down the stream
          const a = Math.min(1, m.t * 8, (1 - m.t) * 5) * surge * (s.alpha ?? 0.6);
          drawGlow(m.c, x, y, sz * m.s * (0.8 + 0.4 * surge), a);
          if (s.dark) { ctx.globalCompositeOperation = 'source-over'; drawGlow(s.dark, x, y, sz * m.s * 0.45, a * 0.9); ctx.globalCompositeOperation = 'lighter'; }
          else drawGlow('white', x, y, sz * m.s * 0.22, a * 0.8); }
      } } };
    },
    // magic of one kind travelling along a hand-drawn path with curls (a Catmull-Rom spline through pts); each kind has a
    // temper of its own, so the five never move alike
    // {items:[{pts:[[x,y],...], kind, colors, count, speed (s per trip), size, alpha, spread, ph, surge (how much the sigil's surge brightens it),
    //   helix:{amp,turns,speed}, wave:{amp,waves,speed,gust (how wildly the amplitude swings)}, jitter,
    //   rhythm:{type:'steady'|'pulse'|'packets'|'heart', k (waves along the path), w (speed), period (s per heartbeat),
    //           base (brightness between beats), swell (size gain on a beat)},
    //   tempo:{amp, k, w (the pace swells and slackens along the path, so motes bunch and thin out), gust (the whole
    //          stream rushing and stalling), wild (each mote's pace wanders at random)},
    //   ribbon (width of the faint trail), trail: 'plain' | 'torrent' (frothing strands) | 'shadow' (a dark band throbbing
    //          with the heartbeat) | 'flicker' (heat shimmer) | 'vine' (a vine growing along, sprouting leaves) | 'halo',
    //   shed:{rate (per s), life:[a,b], speed:[a,b], g (px/s², negative rises), drag, size, colors, along (share of the
    //          stream's pace they keep)}: particles thrown off the stream, drawn in the stream's look,
    //   flares:{every:[a,b], count, size}: sudden flare-ups at a random spot, throwing out a burst,
    //   tendrils:{count, len, width}: dark feelers that unfurl from the stream, reach out and draw back,
    //   feeders:{pts:[[x,y]], every:[a,b], max, size, colors}: wandering lights (will-o'-wisps) that hover at one of pts
    //          for a while, then drift into the start of the stream, taking on its colour}]}
    // kinds: glitter (motes with four-pointed twinkles), droplet (drops stretched along the flow, trailing bubbles),
    //        smoke (dark swelling puffs with a violet rim), ember (sparks with streaks, flickering), leaf (tumbling leaves and spores)
    mana(e) {
      const path = it => {   // sample the spline densely and measure it, so motes move at an even pace
        const p = it.pts, out = [];
        for (let i = 0; i < p.length - 1; i++) {
          const p0 = p[Math.max(0, i - 1)], p1 = p[i], p2 = p[i + 1], p3 = p[Math.min(p.length - 1, i + 2)];
          for (let j = 0; j < 24; j++) { const t = j / 24, t2 = t * t, t3 = t2 * t;
            out.push([0, 1].map(k => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3))); } }
        out.push(p[p.length - 1]);
        const len = [0]; for (let i = 1; i < out.length; i++) len.push(len[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
        const L = len[len.length - 1];
        return { L, at(u) { const d = Math.min(1, Math.max(0, u)) * L; let lo = 0, hi = len.length - 1;
          while (hi - lo > 1) { const m = (lo + hi) >> 1; if (len[m] < d) lo = m; else hi = m; }
          const a = out[lo], b = out[hi], f = (d - len[lo]) / ((len[hi] - len[lo]) || 1), tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty) || 1;
          return [a[0] + tx * f, a[1] + ty * f, tx / tl, ty / tl]; } };
      };
      const n1 = x => (Math.sin(x) + Math.sin(x * 1.73 + 1.3) + Math.sin(x * 2.91 + 4.1)) / 3;   // smooth wobble in -1..1
      const heart = p => { p = ((p % 1) + 1) % 1;   // lub-dub: a strong beat, a weaker one right after, then quiet
        return Math.exp(-Math.pow(p / 0.035, 2)) + Math.exp(-Math.pow((p - 1) / 0.035, 2)) + 0.6 * Math.exp(-Math.pow((p - 0.13) / 0.04, 2)); };
      const ease = k => k * k * (3 - 2 * k);
      const sgn = () => Math.random() < 0.5 ? -1 : 1;
      const newTendril = (it, t) => ({ u: rnd(0.12, 0.88), side: sgn(), t: t || 0, life: rnd(6, 11), curl: rnd(1.5, 3) * sgn(), len: rnd(0.6, 1) * (it.tendrils.len || 60) });
      const its = e.items.map(it => { const P = path(it), n = it.count || 60;
        const o = { ...it, P, ph: it.ph ?? rnd(0, 6.3), free: [], acc: 0, fl: { next: rnd(3, 10), cur: null },
          ms: Array.from({ length: n }, (_, i) => ({ u: i / n + rnd(0, 1 / n), o: rnd(-1, 1), v: rnd(0.85, 1.15), w: 1, q: rnd(0, 6.3),
            strand: i % 2 ? 1 : -1, c: pick(it.colors), s: rnd(0.6, 1.3), rot: rnd(0, 6.3), vr: rnd(-3, 3), drift: [rnd(-1, 1), rnd(-1, 0.3)] })) };
        o.fd = []; o.fnext = rnd(2, 6);
        o.tds = it.tendrils ? Array.from({ length: it.tendrils.count || 4 }, () => newTendril(o, rnd(0, 9))) : [];
        return o; });
      const star = (x, y, r, a, c) => { if (a <= 0.01) return; ctx.globalAlpha = Math.min(1, a); ctx.strokeStyle = col(c); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke(); };
      const line = (P, u0, u1, off) => { ctx.beginPath(); for (let u = u0; u <= u1 + 0.0001; u += 0.008) {
        let [x, y, tx, ty] = P.at(u); const d = off ? off(u) : 0; x -= ty * d; y += tx * d; u > u0 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } };
      const glowLine = (colour, widths, A) => { ctx.strokeStyle = col(colour); for (const [lw, al] of widths) { ctx.lineWidth = lw; ctx.globalAlpha = Math.min(1, al * A); ctx.stroke(); } };

      function trail(it, T, A) {
        const P = it.P, R = it.ribbon; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const breathe = 0.7 + 0.3 * Math.sin(T * 0.8 + it.ph), soft = [[R * 2.2, 0.05], [R, 0.09], [R * 0.25, 0.16]];
        switch (it.trail) {
          case 'torrent':   // several frothing strands tumbling over one another
            line(P, 0, 1); glowLine(it.colors[0], [[R * 2.6, 0.05]], A);
            for (let j = 0; j < 3; j++) { line(P, 0, 1, u => n1(u * 11 + T * (2.4 + j * 0.9) + j * 2.1) * R * 1.1 * Math.min(1, u * 8, (1 - u) * 6));
              glowLine(j ? 'sky' : it.colors[0], [[R * 0.8, 0.1], [R * 0.2, 0.22]], A); }
            break;
          case 'shadow': {  // a dark band through the sky with a violet edge that throbs with the heartbeat
            const rh = it.rhythm || {}, hb = Math.min(1, heart(T / (rh.period || 4)));
            ctx.globalCompositeOperation = 'source-over';   // soft billowing darkness: dark blobs laid along the path
            for (let d = 0; d < P.L; d += R * 0.7) { const u = d / P.L, [x, y, tx, ty] = P.at(u), w = n1(u * 17 - T * 0.25 + it.ph), env = Math.min(1, u * 8, (1 - u) * 5);
              drawGlow(it.dark || 'crust', x - ty * w * R * 0.6, y + tx * w * R * 0.6, R * (2 + 0.8 * n1(u * 9 + T * 0.4)), 0.16 * env * A); }
            ctx.globalCompositeOperation = 'lighter'; line(P, 0, 1); glowLine(it.colors[0], [[R * 3, 0.03 + 0.05 * hb], [R * 0.3, 0.1 + 0.25 * hb]], A);
            break; }
          case 'flicker':   // heat shimmer: the trail glows up and gutters at random
            line(P, 0, 1); glowLine(it.colors[0], soft.map(([w, a]) => [w, a * (0.8 + 0.7 * n1(T * 6 + it.ph))]), A);
            break;
          case 'vine': {    // a vine grows along the path, sprouting leaves, then fades and grows again
            line(P, 0, 1); glowLine(it.colors[0], soft, A * 0.6 * breathe);
            const per = it.cycle || 16, ph = ((T + it.ph * 3) % per) / per, g = ph < 0.55 ? ease(ph / 0.55) : 1, fade = ph < 0.8 ? 1 : 1 - (ph - 0.8) / 0.2;
            if (g < 0.01 || fade <= 0) break;
            const wig = u => Math.sin(u * 46) * 2.5;
            line(P, 0, g, wig); glowLine('teal', [[R * 1.6, 0.1 * fade]], A); glowLine(it.colors[0], [[2.6, 0.75 * fade]], A);
            for (let u = 0.03, i = 0; u < g; u += 0.032, i++) {
              const lg = Math.min(1, (g - u) / 0.06), [x, y, tx, ty] = P.at(u), sd = i % 2 ? 1 : -1, d = wig(u);
              const px = x - ty * d, py = y + tx * d, ang = Math.atan2(ty, tx) + sd * 1.0, r = 6 * lg;
              ctx.save(); ctx.translate(px + Math.cos(ang) * r * 0.8, py + Math.sin(ang) * r * 0.8); ctx.rotate(ang);
              ctx.globalAlpha = Math.min(1, 0.8 * fade * A); ctx.fillStyle = col(i % 3 ? 'green' : 'teal');
              ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.42, 0, 0, 6.283); ctx.fill(); ctx.restore(); }
            if (ph < 0.6) { const [x, y] = P.at(g); drawGlow('yellow', x, y, 18, 0.8 * A); drawGlow('white', x, y, 5, 0.9); }   // the growing tip
            break; }
          case 'halo':      // a calm, steady band of soft light
            line(P, 0, 1); glowLine(it.colors[0], [[R * 3.2, 0.05], [R * 1.4, 0.08], [R * 0.4, 0.14], [1.2, 0.3]], A * (0.85 + 0.15 * Math.sin(T * 0.5 + it.ph)));
            break;
          default: line(P, 0, 1); glowLine(it.colors[0], soft, A * breathe);
        }
      }

      function tendrils(it, T, dt, A) {   // dark feelers unfurling from the stream, reaching out and drawing back
        const W = it.tendrils.width || 3, N = 16;
        for (let j = 0; j < it.tds.length; j++) { let td = it.tds[j]; td.t += dt; td.u += dt * 0.004;
          if (td.t > td.life || td.u > 0.92) td = it.tds[j] = newTendril(it);
          const k = td.t / td.life, ext = k < 0.4 ? ease(k / 0.4) : k < 0.7 ? 1 : 1 - ease((k - 0.7) / 0.3);
          if (ext < 0.02) continue;
          const [x0, y0, tx, ty] = it.P.at(td.u), a0 = Math.atan2(tx * td.side, -ty * td.side), seg = td.len * ext / N, pts = [[x0, y0]];
          for (let i = 1; i <= N; i++) { const f = i / N, a = a0 + td.curl * f * f + 0.35 * Math.sin(T * 0.7 + td.u * 20 + f * 4);
            const [px, py] = pts[i - 1]; pts.push([px + Math.cos(a) * seg, py + Math.sin(a) * seg]); }
          ctx.lineCap = 'round';
          for (const pass of [0, 1]) {   // a faint violet glow around it, then the dark body, tapering to the tip
            ctx.globalCompositeOperation = pass ? 'source-over' : 'lighter';
            ctx.strokeStyle = col(pass ? (it.dark || 'crust') : it.colors[0]);
            for (let i = 1; i <= N; i++) { const f = i / N; ctx.lineWidth = (W * (1 - f) + 0.6) * (pass ? 1 : 3.5);
              ctx.globalAlpha = Math.min(1, (pass ? 0.55 * (1 - f * 0.6) : 0.14) * ext * A);
              ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); } }
          ctx.globalCompositeOperation = 'lighter';
          const [ex, ey] = pts[N]; drawGlow(it.colors[0], ex, ey, 9, 0.5 * ext * A); }
      }

      function feeders(it, T, dt, A) {   // wandering lights that hover a while, then are drawn into the stream
        const f = it.feeders, fd = it.fd;
        if (T > it.fnext && fd.length < (f.max || 3)) { const [px, py] = pick(f.pts);
          fd.push({ x0: px + rnd(-20, 20), y0: py + rnd(-10, 10), t: 0, hover: rnd(3, 7), travel: rnd(4, 7), c: pick(f.colors || ['teal']), q: rnd(0, 6.3), s: rnd(0.8, 1.2) });
          it.fnext = T + rnd(...(f.every || [4, 9])); }
        for (let i = fd.length - 1; i >= 0; i--) { const w = fd[i]; w.t += dt;
          const hx = w.x0 + Math.sin(w.t * 0.7 + w.q) * 16, hy = w.y0 + Math.sin(w.t * 1.1 + w.q * 2) * 8;
          let x = hx, y = hy, k = 0;
          if (w.t > w.hover) { k = (w.t - w.hover) / w.travel; if (k >= 1) { fd.splice(i, 1); continue; }
            const e = ease(k), [tx, ty] = it.P.at(0.03), cx = (hx + tx) / 2, cy = Math.min(hy, ty) - 70;   // a soft arc up into the stream
            x = (1 - e) * (1 - e) * hx + 2 * (1 - e) * e * cx + e * e * tx; y = (1 - e) * (1 - e) * hy + 2 * (1 - e) * e * cy + e * e * ty; }
          const a = Math.min(1, w.t) * (k > 0.85 ? (1 - k) / 0.15 : 1) * (0.75 + 0.25 * Math.sin(w.t * 2.3 + w.q)) * Math.min(1, A), s = (f.size || 14) * w.s * (1 - k * 0.4);
          drawGlow(w.c, x, y, s, a * 0.8 * (1 - k)); drawGlow(it.colors[0], x, y, s, a * 0.8 * k); drawGlow('white', x, y, s * 0.15, a * 0.9); }
      }

      function particles(it, T, dt, A) {   // what the stream throws off: spray, flames, sinking smoke, blessings, spores
        const sh = it.shed || {}, fr = it.free;
        if (it.shed) { it.acc += dt * sh.rate * (1 + surge * 2);
          while (it.acc >= 1) { it.acc--; const m = pick(it.ms); if (m.x == null || m.u < 0.06 || m.u > 0.94) continue;
            const sd = sgn(), sp = rnd(...(sh.speed || [10, 30])), al = (sh.along ?? 0.3) * rnd(0.5, 1.5) * it.P.L / (it.speed || 9);
            fr.push({ x: m.x, y: m.y, vx: -m.ty * sd * sp + m.tx * al + rnd(-0.3, 0.3) * sp, vy: m.tx * sd * sp + m.ty * al + rnd(-0.3, 0.3) * sp,
              t: 0, life: rnd(...(sh.life || [1, 2])), g: sh.g || 0, dr: sh.drag ?? 1, c: pick(sh.colors || it.colors), s: (sh.size || 4) * rnd(0.6, 1.3), q: rnd(0, 6.3) }); } }
        if (fr.length > 500) fr.splice(0, fr.length - 500);
        for (let i = fr.length - 1; i >= 0; i--) { const p = fr[i]; p.t += dt; if (p.t > p.life) { fr.splice(i, 1); continue; }
          const dk = Math.max(0, 1 - p.dr * dt); p.vx *= dk; p.vy *= dk; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
          const k = p.t / p.life, s = p.s, kind = it.kind;
          if (kind === 'droplet') { const a = (1 - k) * Math.min(1, k * 10) * A * 0.9;
            drawGlow(p.c, p.x, p.y, s * 1.3, a * 0.55); drawGlow('white', p.x, p.y, s * 0.35, a);
          } else if (kind === 'ember') { const fl = 0.55 + 0.45 * Math.sin(T * 29 + p.q * 7), a = (1 - k) * A * fl;
            drawGlow(k < 0.3 ? 'yellow' : p.c, p.x, p.y, s * (1.4 - k), a * 0.8); drawGlow('yellow', p.x, p.y, s * 0.3 * (1 - k), a);
          } else if (kind === 'smoke') { const pf = Math.sin(k * Math.PI), g = 1 + k * 2.5;
            drawGlow(p.c, p.x, p.y, s * 1.8 * g, A * 0.3 * pf);
            ctx.globalCompositeOperation = 'source-over'; drawGlow(it.dark || 'crust', p.x, p.y, s * g, A * 0.55 * pf); ctx.globalCompositeOperation = 'lighter';
          } else if (kind === 'glitter') { const a = Math.sin(k * Math.PI) * A, x = p.x + Math.sin(p.t * 1.6 + p.q) * 7;
            drawGlow(p.c, x, p.y, s * 1.6, a * 0.45); drawGlow('white', x, p.y, s * 0.3, a * 0.9);
            const tw = Math.pow(Math.max(0, Math.sin(T * 2.2 + p.q * 5)), 10); star(x, p.y, s * (1 + 2 * tw), a * tw, 'white');
          } else { const a = Math.sin(k * Math.PI) * A, x = p.x + Math.sin(p.t * 2 + p.q) * 5;
            drawGlow(p.c, x, p.y, s * 1.2, a * 0.6); drawGlow('white', x, p.y, s * 0.25, a * 0.7); } }
        if (it.flares) { const f = it.flares, F = it.fl;   // a sudden flare-up somewhere along the stream
          if (!F.cur && T > F.next) { const [x, y] = it.P.at(rnd(0.15, 0.85)); F.cur = { x, y, t: 0 };
            for (let i = 0; i < (f.count || 25); i++) { const a = rnd(0, 6.283), sp = rnd(50, 190);
              fr.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, t: 0, life: rnd(0.5, 1.3), g: sh.g ?? -80, dr: 1.6, c: pick(it.colors), s: (sh.size || 5) * rnd(0.8, 1.5), q: rnd(0, 6.3) }); } }
          if (F.cur) { const c = F.cur; c.t += dt; const k = c.t / 0.9;
            if (k >= 1) { F.cur = null; F.next = T + rnd(...(f.every || [4, 10])); }
            else { const b = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
              drawGlow('peach', c.x, c.y, (f.size || 50) * (0.6 + k), b * 0.8 * A); drawGlow('yellow', c.x, c.y, (f.size || 50) * 0.35, b * A); drawGlow('white', c.x, c.y, 8, b); } } }
      }

      return { add: true, draw(T, dt) { for (const it of its) {
        const dur = it.speed || 9, sz = it.size || 7, A = (it.alpha ?? 0.7) * (1 + surge * (it.surge ?? 0.8)), rh = it.rhythm || {}, P = it.P, tm = it.tempo;
        if (it.ribbon) trail(it, T, A);
        if (it.tendrils) tendrils(it, T, dt, A);
        if (it.feeders) feeders(it, T, dt, A);
        const gust = tm && tm.gust ? tm.gust * n1(T * 0.45 + it.ph * 3) : 0;
        for (const m of it.ms) {
          let vf = 1;
          if (tm) { vf = 1 + (tm.amp || 0) * n1(m.u * (tm.k || 3) * 6.283 - T * (tm.w || 1) + it.ph) + gust;
            if (tm.wild) { m.w += (Math.random() - 0.5) * tm.wild * dt * 8 + (1 - m.w) * dt; vf *= Math.max(0.15, m.w); }
            vf = Math.max(0.12, vf); }
          m.u += dt / dur * m.v * vf * (1 + surge * 0.6); if (m.u > 1) { m.u -= 1; m.o = rnd(-1, 1); m.c = pick(it.colors); m.w = 1; }
          let [x, y, tx, ty] = P.at(m.u); const nx = -ty, ny = tx, env = Math.min(1, m.u * P.L / 60, (1 - m.u) * 6);   // fade in over the first 60 px
          let off = m.o * (it.spread || 4);
          if (it.helix) off += m.strand * Math.sin(m.u * it.helix.turns * 6.283 - T * (it.helix.speed || 2) + it.ph) * it.helix.amp * env;
          if (it.wave) { const wv = it.wave, amp = wv.amp * (wv.gust ? Math.max(0.15, 1 + wv.gust * n1(T * 0.8 + m.u * 3 + it.ph)) : 1);
            off += Math.sin(m.u * wv.waves * 6.283 - T * (wv.speed || 2) + it.ph) * amp * env; }
          if (it.jitter) off += (Math.sin(T * 23 + m.q) + Math.sin(T * 37 + m.q * 2)) * it.jitter * 0.5;
          x += nx * off; y += ny * off; m.x = x; m.y = y; m.tx = tx; m.ty = ty;
          let r = 1, beat = 0;   // the rhythm: how bright this stretch of the stream is right now
          if (rh.type === 'pulse') r = 0.35 + 0.65 * Math.max(0, Math.sin(m.u * (rh.k || 6) - T * (rh.w || 2) + it.ph));
          else if (rh.type === 'packets') r = 0.18 + 0.82 * Math.pow(Math.max(0, Math.sin((m.u - T / dur) * (rh.k || 4) * Math.PI + it.ph)), 3);
          else if (rh.type === 'heart') { beat = Math.min(1, heart(T / (rh.period || 3) - m.u * (rh.k || 1.5))); r = (rh.base ?? 0.35) + (1 - (rh.base ?? 0.35)) * beat; }
          const a = env * r * A;
          if (a < 0.01) continue;
          const kind = it.kind, s = sz * m.s * (1 + (rh.swell || 0) * beat);
          if (kind === 'glitter') {
            drawGlow(m.c, x, y, s * 1.3, a * 0.6); drawGlow('white', x, y, s * 0.25, a);
            const tw = Math.pow(Math.max(0, Math.sin(T * 3 + m.q * 5)), 12);   // now and then a mote flashes into a four-pointed star
            star(x, y, s * (0.8 + 1.6 * tw), a * tw, 'white');
          } else if (kind === 'droplet') {
            const st = 1 + 0.6 * (vf - 1);   // drops stretch out where the torrent rushes
            ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(ty, tx)); ctx.globalAlpha = Math.min(1, a * 0.8);
            ctx.drawImage(glow(m.c), -s * 2.2 * st, -s * 0.8, s * 4.4 * st, s * 1.6); ctx.restore();
            drawGlow('white', x + tx * s * 0.6, y + ty * s * 0.6, s * 0.3, a * 0.8);
            if (m.s > 1.15) drawGlow(m.c, x - tx * s * 3 + nx * Math.sin(T * 4 + m.q) * 4, y - ty * s * 3 + ny * Math.sin(T * 4 + m.q) * 4, s * 0.4, a * 0.5);   // a bubble trailing behind
          } else if (kind === 'smoke') {
            const age = (m.u * 7 + m.q) % 1, grow = 0.6 + age * 1.6;   // puffs swell and drift a little off the path as they go
            const sx = x + m.drift[0] * age * 14, sy = y + m.drift[1] * age * 14;
            const pf = Math.sin(age * Math.PI);
            drawGlow(m.c, sx, sy, s * 2.2 * grow, a * 0.45 * pf);   // a violet halo, then the dark core of the puff over it
            ctx.globalCompositeOperation = 'source-over'; drawGlow(it.dark || 'crust', sx, sy, s * 1.0 * grow, a * 0.75 * pf);
            ctx.globalCompositeOperation = 'lighter';
            if (m.s > 1.15) { drawGlow('mauve', x, y, s * 0.6, a * 0.8); drawGlow('white', x, y, s * 0.15, a * 0.7); }   // violet sparks inside the smoke
          } else if (kind === 'ember') {
            const fl = 0.6 + 0.4 * Math.sin(T * 31 + m.q * 7), vx = tx * (P.L / dur) * m.v * vf, vy = ty * (P.L / dur) * m.v * vf;
            ctx.globalAlpha = Math.min(1, a * fl); ctx.strokeStyle = col(m.c); ctx.lineWidth = s * 0.28; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - vx * 0.05, y - vy * 0.05); ctx.stroke();   // a short streak behind the spark
            drawGlow(m.c, x, y, s * 1.1, a * fl * 0.7); drawGlow('yellow', x, y, s * 0.3, a * fl);
          } else if (kind === 'leaf') {
            if (m.s > 0.95) {   // a small leaf tumbling along
              m.rot += m.vr * dt; const fp = Math.cos(T * 2.5 + m.q);
              ctx.save(); ctx.translate(x, y); ctx.rotate(m.rot); ctx.globalAlpha = Math.min(1, a * 0.9); ctx.fillStyle = col(m.c);
              ctx.beginPath(); ctx.ellipse(0, 0, s * 0.7, Math.max(0.12, Math.abs(fp)) * s * 0.32, 0, 0, 6.283); ctx.fill(); ctx.restore();
              drawGlow(m.c, x, y, s * 1.2, a * 0.35);
            } else { drawGlow(m.c, x, y, s * 0.9, a * 0.6); drawGlow('white', x, y, s * 0.18, a * 0.7); }   // spores
          } else { drawGlow(m.c, x, y, s, a); drawGlow('white', x, y, s * 0.22, a * 0.8); }
        }
        particles(it, T, dt, A);
      } } };
    },
    // a summoning circle on the ground, drawn between given points in perspective: a pentagram through the five
    // points (each line blending the colours of its two ends), an ellipse with turning runes, pulses running round
    // the star, sparks rising from the lines; every `every` seconds the five come together: it flares, a column of
    // light rises to `up`, and the shared surge brightens the streams and the vortex
    // {pts:[[x,y]x5], colors:[x5], cx, cy, rx, ry, every:[min,max], up:[x,y], column (false: no column), alpha}
    sigil(e) {
      const P = e.pts, C = e.colors, order = [0, 2, 4, 1, 3], ev = e.every || [40, 70];
      let next = rnd(12, 25), at = -99;
      const sparks = [];
      const runes = Array.from({ length: 24 }, (_, i) => ({ a: i / 24 * 6.283, g: Array.from({ length: 3 }, () => [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)]) }));
      const seg = (a, b, w, al, c1, c2) => { const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]); g.addColorStop(0, col(c1)); g.addColorStop(1, col(c2));
        ctx.strokeStyle = g; ctx.lineWidth = w; ctx.globalAlpha = Math.min(1, al); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
      return { add: true, layer: 'back', draw(T, dt) {
        if (T > next) { at = T; next = T + rnd(ev[0], ev[1]); }
        const d = T - at, fl = d < 0 ? 0 : d < 1 ? d : d < 4 ? 1 : d < 7 ? 1 - (d - 4) / 3 : 0, F = fl * fl * (3 - 2 * fl);
        surge = F;
        const base = (e.alpha ?? 0.5) * (0.75 + 0.25 * Math.sin(T * 0.6)), A = base + F * 0.6;
        ctx.lineCap = 'round';
        // the outer ring and a thinner inner one, in turning colours
        for (const [k, w, al] of [[1, 4, 0.5], [1, 12, 0.12], [0.88, 2, 0.4]]) {
          const g = ctx.createLinearGradient(e.cx - e.rx, 0, e.cx + e.rx, 0);
          C.forEach((c, i) => g.addColorStop(((i / 5 + T * 0.03) % 1), col(c)));
          ctx.strokeStyle = g; ctx.lineWidth = w; ctx.globalAlpha = Math.min(1, al * A * 1.6);
          ctx.beginPath(); ctx.ellipse(e.cx, e.cy, e.rx * k, e.ry * k, 0, 0, 6.283); ctx.stroke(); }
        // runes between the two rings, slowly turning
        ctx.lineWidth = 1.2;
        for (const r of runes) { const a = r.a + T * 0.05, x = e.cx + Math.cos(a) * e.rx * 0.95, y = e.cy + Math.sin(a) * e.ry * 0.95;
          ctx.strokeStyle = col(C[Math.floor(((a / 6.283) % 1 + 1) % 1 * 5)]); ctx.globalAlpha = Math.min(1, A * 1.2); ctx.lineWidth = 1.6;
          ctx.beginPath(); for (const [x0, y0, x1, y1] of r.g) { ctx.moveTo(x + x0 * 4, y + y0 * 1.6); ctx.lineTo(x + x1 * 4, y + y1 * 1.6); } ctx.stroke(); }
        // the star: a wide soft glow, then the line, then a bright core
        for (let i = 0; i < 5; i++) { const a = P[order[i]], b = P[order[(i + 1) % 5]], c1 = C[order[i]], c2 = C[order[(i + 1) % 5]];
          seg(a, b, 18, A * 0.16, c1, c2); seg(a, b, 6, A * 0.6, c1, c2); seg(a, b, 2.2, A * 0.9, c1, c2); seg(a, b, 0.9, A * 0.6, 'white', 'white'); }
        // pulses running round the star, one after another
        for (let k = 0; k < 3; k++) { const p = ((T * 0.18 + k / 3) % 1) * 5, i = Math.floor(p), f = p - i;
          const a = P[order[i]], b = P[order[(i + 1) % 5]], x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
          drawGlow(C[order[i]], x, y, 26 + F * 20, 0.7 * A + 0.3); drawGlow('white', x, y, 6, 0.9); }
        // sparks rising off the lines (more of them while it flares)
        if (Math.random() < dt * (4 + F * 30)) { const i = Math.random() * 5 | 0, f = Math.random(), a = P[order[i]], b = P[order[(i + 1) % 5]];
          sparks.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, c: Math.random() < 0.5 ? C[order[i]] : C[order[(i + 1) % 5]], t: 0, max: rnd(1.5, 3), v: rnd(15, 35) }); }
        for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.t += dt; if (s.t > s.max) { sparks.splice(i, 1); continue; }
          s.y -= s.v * dt; const k = s.t / s.max; drawGlow(s.c, s.x + Math.sin(T * 3 + i) * 3, s.y, 6, Math.sin(k * Math.PI) * 0.8); }
        // the convergence: the ground glows and a column of light rises to the vortex
        if (F > 0.01) {
          ctx.globalAlpha = F * 0.35; ctx.drawImage(glow('lavender'), e.cx - e.rx * 1.3, e.cy - e.ry * 1.6, e.rx * 2.6, e.ry * 3.2);
        }
        if (F > 0.01 && e.column !== false) {
          const up = e.up || [e.cx, e.cy - 200], g = ctx.createLinearGradient(0, e.cy, 0, up[1] - 40);
          g.addColorStop(0, col('lavender') + 'cc'); g.addColorStop(0.7, col('rosewater') + '55'); g.addColorStop(1, col('rosewater') + '00');
          const w = 34 + 10 * Math.sin(T * 5);
          for (const [k, al] of [[2.2, 0.35], [1, 0.8], [0.35, 1]]) {   // a soft wide column with a brighter heart
            ctx.fillStyle = g; ctx.globalAlpha = Math.min(1, F * al);
            ctx.beginPath(); ctx.moveTo(e.cx - w * k, e.cy); ctx.lineTo(e.cx + w * k, e.cy); ctx.lineTo(up[0] + w * k * 0.4, up[1] - 40); ctx.lineTo(up[0] - w * k * 0.4, up[1] - 40); ctx.fill(); }
        }
        if (d > 0.8 && d < 3.3) {   // the moment the five meet: a ring of light runs out across the ground and fades
          const k = (d - 0.8) / 2.5, ez = 1 - Math.pow(1 - k, 3);
          for (const [lw, al] of [[10, 0.25], [3, 0.8]]) { ctx.lineWidth = lw; ctx.globalAlpha = (1 - k) * al; ctx.strokeStyle = col(C[Math.floor(T * 4) % 5]);
            ctx.beginPath(); ctx.ellipse(e.cx, e.cy, e.rx * (1 + ez * 1.6), e.ry * (1 + ez * 1.6), 0, 0, 6.283); ctx.stroke(); }
        }
      } };
    },
    // pale birds circling a place in wide, unhurried loops: a few wing beats, then a long glide
    // {x, y, rx:[min,max], ry:[min,max], count, color, alpha, size, glow}
    doves(e) {
      const rx = e.rx || [80, 200], ry = e.ry || [20, 50];
      const bs = Array.from({ length: e.count || 5 }, () => ({ a: rnd(0, 6.3), w: rnd(0.25, 0.4) * (Math.random() < 0.7 ? 1 : -1), rx: rnd(rx[0], rx[1]),
        ry: rnd(ry[0], ry[1]), ph: rnd(0, 6.3), s: rnd(0.8, 1.15) * (e.size || 1), dy: rnd(-20, 20) }));
      return { add: false, draw(T, dt) {
        for (const b of bs) { b.a += b.w * dt;
          const x = e.x + Math.cos(b.a) * b.rx, y = e.y + b.dy + Math.sin(b.a) * b.ry + Math.sin(T * 0.7 + b.ph) * 6;
          const beat = Math.max(0, Math.sin(T * 0.45 + b.ph)) > 0.55;   // flapping now and then, gliding in between
          const f = beat ? Math.sin(T * 9 + b.ph) : -0.25 + 0.08 * Math.sin(T * 1.5 + b.ph), s = b.s, span = 9 * s, tip = -f * 6 * s;
          const dir = Math.sign(-Math.sin(b.a) * b.w) || 1;   // which way it flies along the loop
          if (e.glow) drawGlow(e.glow, x, y, 10 * s, 0.25);
          ctx.globalAlpha = e.alpha ?? 0.9; ctx.strokeStyle = ctx.fillStyle = col(e.color || 'rosewater'); ctx.lineWidth = 1.8 * s; ctx.lineCap = 'round';
          ctx.beginPath();
          for (const d of [-1, 1]) { ctx.moveTo(x, y); ctx.quadraticCurveTo(x + d * span * 0.45, y - 3 * s + tip * 0.5, x + d * span, y + tip); }
          ctx.stroke();
          ctx.beginPath(); ctx.ellipse(x + dir * 1.5 * s, y + 0.8 * s, 3.2 * s, 1.5 * s, 0, 0, 6.283); ctx.fill();   // body, head forward
        } } };
    },
    // a volcano erupting now and then: the crater flares, glowing bombs fly out on arcs and fall, ash billows up;
    // in between it spits a few sparks  {x, y, every:[min,max], count, speed:[min,max], spread (rad), gravity, size,
    // colors, ash (colour), plume (px the ash rises)}
    eruption(e) {
      const ev = e.every || [10, 25], g = e.gravity || 140, sp = e.speed || [120, 260], bombs = [], ash = [];
      let next = rnd(3, ev[0]), at = -99;
      const fire = (n, k) => { for (let i = 0; i < n; i++) { const an = -Math.PI / 2 + rnd(-1, 1) * (e.spread || 0.7), v = rnd(sp[0], sp[1]) * k;
        bombs.push({ x: e.x + rnd(-6, 6), y: e.y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, t: 0, max: rnd(2.5, 4.5), s: rnd(0.5, 1.3) * (e.size || 6),
          c: pick(e.colors || ['yellow', 'peach', 'red']), px: e.x, py: e.y }); } };
      return { add: true, draw(T, dt) {
        if (T > next) { at = T; next = T + rnd(ev[0], ev[1]); fire(e.count || 40, 1);
          for (let i = 0; i < 14; i++) ash.push({ x: e.x + rnd(-15, 15), y: e.y - rnd(0, 20), vx: rnd(-14, 6), vy: -rnd(25, 60), r: rnd(14, 26), t: 0, max: rnd(7, 12) }); }
        if (Math.random() < dt * 2) fire(1, 0.45);   // a spark spat out now and then
        if (e.fountain && T - at < e.fountain) {   // after the blast a lava fountain keeps playing for a while, weaker and weaker
          const k = 1 - (T - at) / e.fountain; if (Math.random() < dt * 60 * k) fire(1, 0.55 + 0.45 * k);
          if (Math.random() < dt * 6 * k) ash.push({ x: e.x + rnd(-10, 10), y: e.y - 10, vx: rnd(-10, 4), vy: -rnd(30, 70), r: rnd(12, 22), t: 0, max: rnd(6, 10) }); }
        const d = T - at, F = d < 0 ? 0 : d < 0.25 ? d / 0.25 : Math.max(0, 1 - (d - 0.25) / 3.5);
        if (F > 0) { drawGlow('peach', e.x, e.y, 140 + 80 * F, 0.5 * F); drawGlow('yellow', e.x, e.y, 40 + 30 * F, 0.8 * F);
          if (d < 0.6) drawGlow('red', e.x, e.y - 40, 420 * (0.4 + d), 0.35 * (1 - d / 0.6)); }   // the flash lights up the sky
        drawGlow('peach', e.x, e.y + 6, 36, 0.25 + 0.1 * Math.sin(T * 3));   // the crater's own steady glow
        ctx.globalCompositeOperation = 'source-over';   // ash: dark clouds rising, swelling and drifting with the wind
        for (let i = ash.length - 1; i >= 0; i--) { const a = ash[i]; a.t += dt; if (a.t > a.max) { ash.splice(i, 1); continue; }
          const k = a.t / a.max; a.x += (a.vx - 8) * dt; a.y += a.vy * dt * (1 - k * 0.7);
          drawGlow(e.ash || 'surface1', a.x, a.y, a.r * (1 + k * 3), Math.sin(k * Math.PI) * 0.55); }
        ctx.globalCompositeOperation = 'lighter';
        for (let i = bombs.length - 1; i >= 0; i--) { const b = bombs[i]; b.t += dt; if (b.t > b.max) { bombs.splice(i, 1); continue; }
          b.px = b.x; b.py = b.y; b.vy += g * dt; b.x += b.vx * dt; b.y += b.vy * dt;
          const k = b.t / b.max, a = (1 - k) * (0.6 + 0.4 * Math.sin(T * 25 + i));
          ctx.globalAlpha = a * 0.7; ctx.strokeStyle = col(b.c); ctx.lineWidth = b.s * 0.6; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.06, b.y - b.vy * 0.06); ctx.stroke();
          drawGlow(b.c, b.x, b.y, b.s * 2 * (1 - k * 0.5), a); drawGlow('white', b.x, b.y, b.s * 0.4, a * (1 - k)); }
      } };
    },
    // glowing drops gathering at points and falling into the void, faster and faster, fading as they go
    // {points:[[x,y]], every:[min,max] (pause between drops per point), fall (px), gravity, size, colors}
    drips(e) {
      const ev = e.every || [2, 6], g = e.gravity || 120;
      const ds = e.points.map(p => ({ x: p[0], y: p[1], t: 0, wait: rnd(0, ev[1]), grow: rnd(0.8, 1.6), c: pick(e.colors || ['peach']) }));
      return { add: true, draw(T, dt) { for (const d of ds) {
        if (d.wait > 0) { d.wait -= dt; const k = Math.max(0, 1 - d.wait / d.grow);   // the drop swells at the edge before it lets go
          drawGlow(d.c, d.x, d.y, (e.size || 5) * (0.5 + k), 0.3 + 0.5 * k); continue; }
        d.t += dt; const dy = 0.5 * g * d.t * d.t, k = dy / (e.fall || 300);
        if (k >= 1) { d.t = 0; d.wait = rnd(ev[0], ev[1]); d.grow = Math.min(d.wait, rnd(0.8, 1.6)); d.c = pick(e.colors || ['peach']); continue; }
        const y = d.y + dy, v = g * d.t, a = 1 - k;
        ctx.globalAlpha = a * 0.6; ctx.strokeStyle = col(d.c); ctx.lineWidth = (e.size || 5) * 0.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(d.x, y); ctx.lineTo(d.x, y - Math.min(40, v * 0.08)); ctx.stroke();
        drawGlow(d.c, d.x, y, (e.size || 5) * 1.6, a * 0.8); drawGlow('yellow', d.x, y, (e.size || 5) * 0.4, a);
      } } };
    },
    // a faint rainbow arc (in spray or mist), breathing slowly  {x, y (centre), r, width, a0, a1 (angles in degrees), alpha, speed}
    rainbow(e) {
      const cols = ['red', 'peach', 'yellow', 'green', 'sapphire', 'mauve'];
      return { add: true, draw(T) {
        const k = 0.55 + 0.45 * Math.sin(T * (e.speed || 0.15)), w = e.width || 18;
        ctx.lineCap = 'round';
        cols.forEach((c, i) => { ctx.strokeStyle = col(c); ctx.lineWidth = w / cols.length * 1.6; ctx.globalAlpha = (e.alpha ?? 0.18) * k;
          ctx.beginPath(); ctx.arc(e.x, e.y, e.r - i * w / cols.length, (e.a0 ?? 200) * Math.PI / 180, (e.a1 ?? 340) * Math.PI / 180); ctx.stroke(); });
      } };
    },
    // a slow whirl of motes spiralling in towards a centre, which breathes with a soft glow
    // {x, y, rx, ry, count, colors, speed (turns per s), size, alpha, core (colour), coreR, rise (px the motes lift while spiralling)}
    vortex(e) {
      const ms = Array.from({ length: e.count || 60 }, () => ({ a: rnd(0, 6.3), r: Math.random(), v: rnd(0.7, 1.3), c: pick(e.colors || ['mauve']), s: rnd(0.5, 1.2) }));
      return { add: true, draw(T, dt) {
        const k = (0.6 + 0.4 * Math.sin(T * 0.7)) * (1 + surge * 1.5), sp = 1 + surge * 2;
        if (e.core) { drawGlow(e.core, e.x, e.y, (e.coreR || 60) * (0.9 + 0.2 * k), (e.coreA ?? 0.35) * k); drawGlow('white', e.x, e.y, (e.coreR || 60) * 0.25, 0.3 * k); }
        for (const m of ms) { m.a += dt * Math.PI * 2 * (e.speed || 0.08) * m.v * sp / (0.35 + m.r); m.r -= dt * 0.05 * m.v * sp;
          if (m.r < 0.04) { m.r = 1; m.a = rnd(0, 6.3); m.c = pick(e.colors || ['mauve']); }
          const x = e.x + Math.cos(m.a) * e.rx * m.r, y = e.y + Math.sin(m.a) * e.ry * m.r - (1 - m.r) * (e.rise || 0);
          const a = Math.min(1, (1 - m.r) * 4) * Math.min(1, m.r * 6) * (e.alpha ?? 0.6) * (1 + surge * 0.6);
          drawGlow(m.c, x, y, (e.size || 6) * m.s, a); drawGlow('white', x, y, (e.size || 6) * m.s * 0.2, a * 0.7); }
      } };
    },
    // now and then a planeswalker's spark: a point flashes, a ring and a few rays burst from it and fade
    // {x0,x1,y0,y1, every:[min,max], colors, r (ring size), alpha}
    spark(e) {
      const ev = e.every || [25, 60]; let next = rnd(5, ev[1]), cur = null;
      return { add: true, draw(T, dt) {
        if (!cur && T > next) cur = { x: rnd(e.x0, e.x1), y: rnd(e.y0, e.y1), t: 0, c: pick(e.colors || ['mauve']), rays: Array.from({ length: 7 }, () => [rnd(0, 6.3), rnd(0.5, 1)]) };
        if (!cur) return;
        cur.t += dt; const d = 1.8, k = cur.t / d; if (k >= 1) { cur = null; next = T + rnd(ev[0], ev[1]); return; }
        const R = e.r || 120, fl = Math.max(0, 1 - k * 4), al = e.alpha ?? 0.8;
        drawGlow('white', cur.x, cur.y, 14 + 40 * fl, al * (fl + 0.2 * (1 - k)));
        drawGlow(cur.c, cur.x, cur.y, R * (0.3 + k), al * (1 - k) * 0.5);
        ctx.strokeStyle = col(cur.c); ctx.lineWidth = 2; ctx.globalAlpha = al * (1 - k) * 0.7;
        ctx.beginPath(); ctx.arc(cur.x, cur.y, R * k, 0, 6.283); ctx.stroke();
        for (const [ang, len] of cur.rays) { const r0 = R * k * 0.3, r1 = R * (0.4 + k) * len;
          ctx.beginPath(); ctx.moveTo(cur.x + Math.cos(ang) * r0, cur.y + Math.sin(ang) * r0); ctx.lineTo(cur.x + Math.cos(ang) * r1, cur.y + Math.sin(ang) * r1); ctx.stroke(); }
      } };
    },
    // a far-off dragon gliding across the sky now and then, with slow wing beats  {every:[min,max], y0, y1, speed, size, color, alpha,
    //  ghost (alpha of a faint copy with a light rim drawn over the land, so it shows through trees and islands when it
    //  flies behind them; needs scene.skyMask), rim (its colour)}
    dragon(e) {
      const ev = e.every || [60, 140]; let next = rnd(10, ev[0]), d = null;
      return { add: false, draw(T, dt) {
        if (!d && T > next) { const dir = Math.random() < 0.5 ? 1 : -1; d = { dir, x: dir > 0 ? -150 : IW + 150, y: rnd(e.y0, e.y1), ph: rnd(0, 6.3), s: rnd(0.8, 1.2) * (e.size || 1) }; }
        if (!d) return;
        d.x += d.dir * (e.speed || 60) * dt;
        if (d.x < -200 || d.x > IW + 200) { d = null; next = T + rnd(ev[0], ev[1]); return; }
        shape(T, e.alpha ?? 0.85);
      }, also: e.ghost ? { add: false, layer: 'land', draw(T) { if (d) shape(T, e.ghost, e.rim || 'lavender'); } } : null };
      function shape(T, alpha, rim) {
        const fill = () => { ctx.globalAlpha = alpha; ctx.fill();   // a ghost gets a faint light rim, so it reads even over dark trees
          if (rim) { ctx.strokeStyle = col(rim); ctx.lineWidth = 1.3; ctx.lineJoin = 'round'; ctx.globalAlpha = Math.min(1, alpha * 1.8); ctx.stroke(); } };
        const k = d.s, s = k * d.dir, y = d.y + Math.sin(T * 0.5 + d.ph) * 18, f = Math.sin(T * 1.5 + d.ph);
        const P = (px, py) => [d.x + px * s, y + py * k], M = (px, py) => ctx.moveTo(...P(px, py)), Ln = (px, py) => ctx.lineTo(...P(px, py)),
          Q = (cx, cy, px, py) => ctx.quadraticCurveTo(...P(cx, cy), ...P(px, py));
        ctx.fillStyle = col(e.color || 'crust'); ctx.globalAlpha = alpha;
        const tw = Math.sin(T * 1.5 + d.ph - 1) * 5;   // the tail sways a beat behind the wings
        ctx.beginPath();   // head, neck, body and a long tail ending in a spade
        M(44, -7); Ln(36, -10); Q(30, -9, 24, -6); Q(12, -6, 0, -4); Q(-20, -3, -40, 1 + tw * 0.4); Q(-58, 4 + tw, -72, 3 + tw);
        Ln(-80, -1 + tw); Ln(-78, 5 + tw); Ln(-84, 9 + tw); Ln(-72, 6 + tw); Q(-56, 8 + tw, -40, 5 + tw * 0.4); Q(-18, 5, 0, 4); Q(14, 3, 24, -1); Q(32, -2, 40, -3); Ln(46, -5); fill();
        for (const [side, sh] of [[1, 0], [0.6, 3]]) {   // the near wing, and the far wing smaller and a little behind
          const u = -(0.3 + 0.8 * f) * side, w = (px, py) => [px - sh, py * u - 3];
          ctx.beginPath(); M(...w(12, 0)); Q(...w(10, 30), ...w(-14, 58));      // leading edge out to the swept-back wing tip
          Q(...w(-16, 44), ...w(-22, 36)); Q(...w(-28, 44), ...w(-36, 44)); Q(...w(-34, 32), ...w(-40, 24)); Q(...w(-46, 26), ...w(-52, 22));
          Q(...w(-40, 8), ...w(-24, 1)); Ln(-18 - sh, 2); fill(); }
      }
    },
    // fireflies / floating motes  {x0,x1,y0,y1,count,colors}
    // a washing machine's drum: the round cutout behind the porthole turns in the wash rhythm (one way, rest, the other
    // way, rest), rotated in the circle the elliptical porthole is a perspective view of
    // {src (cutout, alpha falls off radially), x, y (its spot), cx, cy, rx, ry (porthole), speed (rad/s), run, rest, ph,
    //  spinEvery:[min,max] (now and then a fast spin instead), spinSpeed}
    spin(e) {
      const im = Object.assign(new Image(), { src: e.src });
      const run = e.run || 9, rest = e.rest || 3, per = 2 * (run + rest), sp = e.speed || 1.2;
      let a = 0, ph = e.ph ?? rnd(0, per), spinAt = e.spinEvery ? rnd(e.spinEvery[0] * 0.5, e.spinEvery[1]) : Infinity;
      const ease = (u, d) => Math.min(1, u / d, (run - u) / d);   // speed ramps up and down over d seconds
      return { add: false, draw(T, dt) { if (!im.complete || !im.naturalWidth) return;
        let v;
        const ds = T - spinAt, sd = 14;   // a spin lasts 14 s
        if (ds > sd) spinAt = T + rnd(e.spinEvery[0], e.spinEvery[1]);
        if (ds > 0 && ds < sd) v = (e.spinSpeed || 9) * Math.max(0, Math.min(1, ds / 3, (sd - ds) / 3));
        else { const u = (T + ph) % per;
          v = u < run ? sp * Math.max(0, ease(u, 1.5)) : u < run + rest ? 0 : u < 2 * run + rest ? -sp * Math.max(0, ease(u - run - rest, 1.5)) : 0; }
        a += v * dt;
        const bob = v ? Math.sin(T * 5.3) * 0.6 : 0;   // the machine trembles a little while it turns
        ctx.save(); ctx.globalAlpha = 1;
        ctx.translate(e.cx, e.cy + bob); ctx.scale(e.rx / e.ry, 1); ctx.rotate(a); ctx.scale(e.ry / e.rx, 1); ctx.translate(-e.cx, -e.cy);
        ctx.drawImage(im, e.x, e.y); ctx.restore(); } };
    },
    // clock hands showing the real time (system clock on every frame; ?t=ISO and ?speed=n give a test clock)
    // {x, y, r, color, second (colour or false), width, shadow}
    clock(e) {
      const qs = new URLSearchParams(location.search), SPEED = +(qs.get('speed') || 1);
      const TEST = qs.has('t') || SPEED != 1, T0 = qs.has('t') ? Date.parse(qs.get('t')) : Date.now(), R0 = performance.now();
      const now = () => TEST ? T0 + (performance.now() - R0) * SPEED : Date.now();
      const hand = (ang, len, back, w, c, a) => { ctx.globalAlpha = a; ctx.strokeStyle = col(c); ctx.lineWidth = w; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(e.x - Math.sin(ang) * back, e.y + Math.cos(ang) * back); ctx.lineTo(e.x + Math.sin(ang) * len, e.y - Math.cos(ang) * len); ctx.stroke(); };
      return { add: false, draw() {
        const d = new Date(now()), s = d.getSeconds(), m = d.getMinutes() + s / 60, h = (d.getHours() % 12) + m / 60;
        const r = e.r, w = e.width || r * 0.06, c = e.color || 'crust', sh = e.shadow ?? 0.25;
        const hands = [[h / 12 * 6.2832, r * 0.5, r * 0.1, w * 1.3], [m / 60 * 6.2832, r * 0.78, r * 0.12, w]];
        if (sh) for (const [ang, len, back, ww] of hands) { ctx.save(); ctx.translate(r * 0.03, r * 0.04); hand(ang, len, back, ww, 'crust', sh); ctx.restore(); }
        for (const [ang, len, back, ww] of hands) hand(ang, len, back, ww, c, 1);
        if (e.second !== false) hand(s / 60 * 6.2832, r * 0.84, r * 0.18, w * 0.35, e.second || 'red', 0.95);
        ctx.globalAlpha = 1; ctx.fillStyle = col(c); ctx.beginPath(); ctx.arc(e.x, e.y, w * 1.1, 0, 6.283); ctx.fill(); } };
    },
    // headlights passing outside a window now and then: a pair of lights with a soft cone glides along the street
    // and drags a long reflection over the wet road, all clipped to a mask (white = glass) placed at x,y
    // {mask, x, y, every:[min,max], dur:[min,max], y0, y1 (path at the left and right edge), refl (length), color, r, alpha}
    sweep(e) {
      const msk = Object.assign(new Image(), { src: e.mask });
      const off = document.createElement('canvas'), oc = off.getContext('2d');
      const ev = e.every || [25, 60]; let at = rnd(3, ev[1]), dur = 6, dir = 1, w = 0, h = 0;
      return { add: true, draw(T) {
        if (!msk.complete || !msk.naturalWidth) return;
        if (!w) { w = off.width = msk.naturalWidth; h = off.height = msk.naturalHeight; }
        if (T > at + dur) { at = T + rnd(ev[0], ev[1]); dur = rnd(...(e.dur || [5, 8])); dir = Math.random() < 0.5 ? 1 : -1; }
        const u = (T - at) / dur; if (u < 0) return;
        const fx0 = -0.15 * w, fx1 = 1.15 * w, px = dir > 0 ? fx0 + (fx1 - fx0) * u : fx1 - (fx1 - fx0) * u;
        const py = (e.y0 - e.y) + ((e.y1 - e.y0) * px / w);
        const fade = Math.min(1, u * 6, (1 - u) * 6), r = e.r || 40, c = e.color || 'yellow', A = (e.alpha ?? 0.7) * fade;
        oc.globalCompositeOperation = 'source-over'; oc.clearRect(0, 0, w, h); oc.globalCompositeOperation = 'lighter';
        const g = glow(c), dot = (x, y, rr, a) => { oc.globalAlpha = Math.min(1, a); oc.drawImage(g, x - rr, y - rr, rr * 2, rr * 2); };
        // seen from the side: a cone of light thrown ahead, the headlamp, the red tail light a car's length behind
        for (let i = 1; i <= 6; i++) { oc.globalAlpha = A * 0.3 * (1 - i / 7);
          oc.drawImage(g, px + dir * i * r * 1.6 - r * 2, py - r * 0.8, r * 4, r * 1.6); }
        dot(px, py, r, A); dot(px, py, r * 0.35, A);
        oc.globalAlpha = A * 0.8; oc.drawImage(glow('red'), px - dir * r * 6 - r * 0.6, py - r * 0.5, r * 1.2, r);
        const rl = e.refl || 160;                                          // reflection: a stack of squashed glows below
        for (let i = 1; i <= 8; i++) { oc.globalAlpha = A * 0.5 * (1 - i / 9); oc.drawImage(g, px - r * 0.6, py + i * rl / 8 - r * 0.4, r * 2.8, r * 0.8); }
        oc.globalAlpha = 1; oc.globalCompositeOperation = 'destination-in'; oc.drawImage(msk, 0, 0);
        ctx.globalAlpha = 1; ctx.drawImage(off, e.x || 0, e.y || 0);
      } };
    },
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
  const back = [], front = [], skyFx = [], landFx = [];   // land = the inverse of the sky mask (in front of islands, trees...)
  for (const e of S.effects || []) { const f = make[e.type] && make[e.type](e);
    const put = (g, l) => (l === 'sky' ? skyFx : l === 'land' ? landFx : l === 'back' ? back : front).push(g);
    if (f) { put(f, e.layer || f.layer); if (f.also) put(f.also, f.also.layer); } }   // also = a second part on another layer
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
    // stars, bats... drawn on their own canvas, then cut to the open sky ('sky'), or to everything but it ('land')
    for (const [list, op] of [[skyFx, 'destination-in'], [landFx, 'destination-out']]) {
      if (!skyMsk || !list.length) continue;
      const main = ctx, y0 = S.skyMask.y || 0;
      if (skyCv.width !== skyMsk.naturalWidth) { skyCv.width = skyMsk.naturalWidth; skyCv.height = skyMsk.naturalHeight; }
      ctx = skyCtx; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, skyCv.width, skyCv.height);
      ctx.setTransform(1, 0, 0, 1, 0, -y0);
      for (const f of list) { ctx.globalCompositeOperation = f.add ? 'lighter' : 'source-over'; f.draw(T, dt); }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = op; ctx.drawImage(skyMsk, 0, 0);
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
