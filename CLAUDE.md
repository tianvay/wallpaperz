# Mocha Wallpaper – notes for Claude

The app, the folder layout and the `tools\` pipeline are described in `README.md`. This file holds the working rules
for making new animated wallpapers.

## Making a new wallpaper

1. **Plan the effects first.** Before any image exists, decide what will move in the scene and how: things the
   engine draws (rain, aurora, birds, smoke, sparks, stars...) and things that will be cut out and animated
   (a train crossing, swinging lanterns...).
2. **Get the picture from ChatGPT** first. Use the local generator's **FLUX.3 klein** model only when the ChatGPT
   limit is used up.
   - ChatGPT runs in the browser pane (the user signs in there and saves the download to `wallpapers\_todos`).
   - FLUX.3 klein (the fallback; Canal and Forge were made with it): POST `http://127.0.0.1:7860/api/generate` with
     `{"mode": "wallpaper", "model": "flux3", "style": "none", "seed": n, "prompt": ...}` gives 2560x1440 in ~50 s.
     The answer names the file, which is served at `/bild/<name>`. Make a few seeds per idea and let the user pick.
   - Do not use Gemini or the older local models (FLUX.2, Z-Image) for wallpapers: their pictures did not work out
     (Night Train, Oasis, Night Market were all deleted).
3. **In the prompt, explicitly forbid everything that will be animated**, so the picture holds only the static scene.
   Example: for a train crossing a bridge, ask for the empty bridge and a clear sky without aurora – never paint the
   train in and remove it afterwards (the retouched spot and leftovers travel with the cutout).
4. Upscale if needed (`tools\upscale.py`), then build the scene in `tools\build.py` and recolor with `mocha.py`.
   If the pure palette mapping flattens important hues (green plants, teal glow), blend part of the source back in
   (`blend=` in the scene).
5. Check every mask in `tools\_out\dbg_<scene>.jpg` and look at the result up close in the browser
   (`#view=x,y,w,h` zooms into a region) before showing it to the user. Commit only after the user approved it.

## Live time and data

Every wallpaper that shows the time, the date or anything derived from them (sun and moon positions, planets,
seasons, Advent candles...) must read it **from the system clock every time it draws** (`Date.now()` / `new Date()`):
- Never count the time from `performance.now()` or a frame counter: that clock can stand still while the PC sleeps
  or the WebView is suspended, and the page then runs behind. `performance.now()` is only for frame deltas, and for a
  test clock behind `?t=` / `?speed=` (pattern: `const TEST=qs.has('t')||SPEED!=1,now=()=>TEST?T0+(performance.now()-R0)*SPEED:Date.now()`).
- Never compute a date-dependent value once at load and keep it: a wallpaper stays open for weeks. Recompute it while
  drawing, refresh it on a timer, or reload the page when it changes (Mocha Santa Hut's Advent candles).

## Pitfalls already hit

- **Additive effects** (glows, pulses) only truly add on the 2D canvas where something opaque lies beneath; over the
  WebGL layer they are merely laid on top. A foreground band therefore shows a visible seam at its edge. To keep
  stars, bats or planes behind trees, use the `'sky'` layer with `scene.skyMask` instead of a foreground cutout.
- **Cutouts and patches** must come from the saved `background.jpg` pixels (`build()` reloads it); cutting them from the
  exact image makes JPEG differences show up as rectangles.
- The **B channel** (light breathing) draws contour rings on large smooth areas; use it only on small lights.
- The R channel's waterfall mode looks like rain streaks on calm water; still water reads best with drop rings
  (`ripples` with a per-point size cap so rings never cross a bank or a stone).
- Dark thresholds for cutting objects out can catch the night sky as well; check the sprite atlas over a bright
  colour before trusting it.
- 3D kit (`kit3d.js`): `?speed=0` divides by zero in the camera path and renders black; freeze with `?speed=0.001&t=72000`
  (a multiple of 3600, so `?tod=` still holds). `?grab` keeps the canvas readable and exposes `window.__kitFrame(now)` to
  render frames by hand; `?fx=0` shows the old look for before/after shots. Screen-space AO must be applied before the
  transparent things are drawn (the kit's scene pass does that), or fog sheets lose to the ground's contours beneath them.
- The browser pane pauses animation while it is hidden. For a quick check, use a temporary test page that drives
  `requestAnimationFrame` itself, and delete it afterwards.
