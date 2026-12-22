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

## Ideas, decisions and favourites (the user's, keep them)

- **Variety across the collection** (`ideas.md`): an inside and an outside view of one place is fine, not a duplicate
  (clock-tower interior + clock-tower square, Santa's hut + North Pole Workshop). Avoid piling up one kind of scene
  (a 7th mountain landscape): check new ideas against the existing scene types, merge true lookalikes.
- **Rejected: the futuristic rooftop garden in a megacity at night.** Tried as a 2D wallpaper and as the three.js scene
  `3d/mocha-rooftops` (Lego-Space style, seven rounds), both deleted 2026-12-05 ("okay, wird nix"). Never propose or
  rebuild it unasked; if the user brings it back, ask what should be different.
- **Rejected: Mocha Tokyo (Ginza, 2.5 km around the Wako, 14 hand-built sights, Sumida with JMA tides).** Built in full
  and deleted 2026-12-21 ("löschen. gefällt mir nicht"), research and converter included. Never propose or rebuild a
  Tokyo city unasked; if the user brings it back, ask what should be different. (Untermeitingen was dropped before it
  started.)
- **Rejected: Ninjago City (LEGO sets 70620 + Docks 70657) as a private three.js model without studs.** Built from the
  instruction PDFs, then reworked from set photos over many rounds; it never matched the photos (proportions and
  layout off). Given up and deleted 2026-12-21 ("okay, wird nix"), PDFs and test pages included. Never propose or
  rebuild it unasked; if the user brings it back, ask what should be different. Such a model would stay private
  (LEGO's design: a git-ignored folder, never committed or published).
- **Smartwatch dial drafts** (`wallpapers\_entwuerfe\zifferblaetter\index.html`, palettes from the PDF "A Dictionary of
  Color Combinations" or Catppuccin; published as artifact slug 80ae20aa-9126-4cc3-83f0-deb3a2124c97, republish after
  page changes). Round format, platform not decided. Favourites: N° 04, 21, 46, 53, 54, 55, 58, 62, 64, 67, 71, 73, 76,
  80, 94, 97, 99, 100, 103, 104, 106, 107, 122, 123, 126, 127, 139, 145, 159, 161, 197. Dropped: 74, 75, 133, 150
  (Advent, maybe later with seasonal skins), 153, 181 and the rest of rounds 5–6. Dial texts follow the OS language.
  The page has four collapsible sections in this order: Favoriten, Ausgeblendet, Offen, Bearbeitet (no round headers).
  Keep the favourites and their palettes when pruning; offer them first for real watch faces.
- **Desktop clocks** (drafts in `_entwuerfe\desktop\keep.js`, built into `wallpapers\uhren` by `tools\desk\build.py`):
  Abfahrt, Kreidetafel, Terminal, Zeithimmel, Diorama, Bücherregal are built. Never add a coffee mug (rejected twice)
  and no cat or floor lamp in the Diorama. Dropped: Lunarium, Frappé entirely, and Liniennetz, Tageswanderung,
  Kerzenuhr, Zugfahrt, Partitur, Tagesbeet, Leuchtturm, Der Tagesbote, Stickbild, Mobile, Seilbahn, Zen-Garten,
  Setzkasten, Tageszeit, Bullet Journal, Aquarell, Neonschrift, Skelettuhr, Schneekugel, Skyline, Plakat, Scherenschnitt,
  Lampions, Schlüsselbrett, Meridiana, Kassenbon, abstract rings/diagrams, plain "object with a list". The user wants
  calm, informative, legible clocks with a fresh idea and physical detail (wood, perspective), not flat shapes.
- **"N° xx"** always means the card number on the drafts page, which changes when its groups change: look at the page
  before acting on a number.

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

## City wallpapers (`wallpapers\cities\`): the quality standard

The three.js cities (London, Dresden) are built from OpenStreetMap by `tools\osm\<city>.py` and dressed in `city.js`.
**A new city** (the user just names one, e.g. "Berlin"): follow `tools\osm\NEW_CITY.md` at once (sights, research
briefs in parallel subagents, map, hand builds, `tools\osm\gentex.py` textures, checks). The first result must already
be passable. **Every new city is laid out one file per sight from its first commit** (`kit.js`, `sights\<id>.js`, a
registry, `?only=<id>`; section 0b of `NEW_CITY.md`), so builder agents can work on sights in parallel. London and
Dresden stay single-file.

The Dresden Kreuzkirche is the reference the user called "absolut wunderschön": every new city and every new sight
starts at that level, never with generic map blocks.

### Every sight the tour highlights
1. **Research first**, in a subagent, before writing code:
   - OSM outline and every `building:part` (Overpass, out geom), converted into the city's frame.
   - Published heights, plans and sections (Wikipedia de/en, official site, heritage texts, old building surveys).
   - Commons photos from several sides; stage heights cross-checked against the photos.
   - Ask for numbers per stage and part, with a source per number, and say which are photo estimates.
   - Also ask where the sculptures, clocks and lights really are. The Semperoper quadriga stands on the Exedra, not on
     some roof edge.
2. **Take it out of the map** (`HAND_LL` in the converter) and **build it by hand** in `city.js`:
   - Extrusions of the real plan, lathes for domes, helms and onions, boxes and cylinders for orders.
   - Pilasters, columns, cornices with their copper weathering, balustrades, dormers, portals with steps,
     inscriptions drawn on canvas.
   - Never put a shape on top of map geometry and never guess a placement when it can be looked up.
3. **Materials with structure, never flat colours:**
   - Stone: `sandMat(dark)` (ashlar with patina patches; dark 0.3–0.45 reads well).
   - Copper: verdigris with the `copper` pattern. Gilt: `M.gold`.
   - Glass towers: `towerGlass({ mull, floor, fin, hfin })` with mullions, spandrels and office floors lit at night.
   - Stained glass, lead and slate patterns as needed.
   - Where a surface needs a real texture (sgraffito, mosaics, a painted ceiling, a dial), make it: draw it on a
     canvas, or generate it (ChatGPT or the local FLUX.3 klein, see above) and recolour it to the palette.
   - **Textures: always use the local image generator.** Facades, panels, curtain walls, roofs and materials of
     sights are generated with FLUX.3 klein (`/api/generate`, `"model": "flux3"`, 1024×1024, orthographic, evenly lit,
     seamless prompt; a few seeds, pick one) and saved under the city's `tex/`, not left to shader patterns alone.
     The user asked for this explicitly; it is no fallback here, unlike for the wallpaper pictures.
4. **Night matters as much as day:** windows lit (warm, not every one), floodlit stone (`STONES`), glowing domes kept
   subtle (no blobs), lamps.
5. **Live details** from the system clock (`Date.now()` on every frame):
   - Clock hands in the city's time zone.
   - Bells and chimes.
   - Opening hours (e.g. London Eye turning only while open), seasonal things (Christmas markets, steamers).
6. **Camera:** the section's flight must show the whole sight clearly. Check every one: the Gherkin was once hidden
   behind other buildings.
7. **Check before showing:**
   - Close up, from at least two sides, by day and at night (`?grab&pin&focus=N&t=...`, `__cam` / `?cam=`).
   - Look for floating parts, missing roofs, open walls (wrong wall winding), z-fighting and generic map blocks
     left over at the sight.

### The city as a whole
- **Rivers:**
  - A section with the city plan seen from about 2 km above the river.
  - A live river level (Pegel for the Elbe, tide gauge for the Thames: level, rising or falling, next high or low water)
    with a curve in the HUD.
  - Bridges built by hand on their mapped lines, approaches included (bridges that run on over meadows).
  - Water reflections damped when seen from above, so banks and bridges do not shimmer.
- **Audit the converter output:**
  - No map block may overlap a hand-built sight.
  - No slivers (`AUDIT` prints in the converters).
  - Courtyard roofs and atria closed.
- **The HUD shows real, live data** where it exists: weather, sun and moon, the river level, opening hours, market
  seasons, the next chime.
- **Depth range:** the near plane grows with the camera's height (high views flicker otherwise).
