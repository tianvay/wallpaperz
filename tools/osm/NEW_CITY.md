# A new city wallpaper: the playbook

When the user names a city ("Berlin", "Tokio"), the first result they see must already be passable: real map,
the main sights hand-built and textured, a working tour. Never show generic map blocks at a sight. The quality bar is
the Dresden Kreuzkirche; the rules are in CLAUDE.md ("City wallpapers"). This file is the order of work.

## 0. Start everything in parallel (first message)

- **Pick the sights**: 12–20 landmarks a visitor would name first, plus the river, the main square and one
  bridge or two. Write the section list (id, German name, short) before any code.
- **Launch research subagents at once**, one per 1–3 sights, all in the background (see the brief below). Research
  takes 10–20 minutes; build the city base meanwhile.
- **Fetch the map** (`tools/osm/fetch*.py` as the pattern): a detail box round the centre, a wider ring thinned at
  the edges. Keep the `.bin` at 50 MB or less (thin the edge buildings, as `dresden.py` does).

## 0b. Code layout: one file per sight (decided 2026-12-21, for every city after London and Dresden)

London and Dresden keep everything in one `city.js` (3200–3700 lines), so two builders could never work on sights at
the same time. A new city is laid out from its first commit so that every sight lives in its own file and several
builder agents can build sights in parallel:

- **`kit.js`**: the shared building blocks (Build, boxMat, win, lancet, strut, archWallS, pyramidRoof, figure,
  towerGlass, tex, palette mixes). Copied from London/Dresden into this module, never left inside `city.js`.
- **`sights/<id>.js`**: one file per sight, exporting `{ id, build(ctx), update(t, ms, night), section, handLL }`:
  its geometry, its own live parts (clocks, bells, lifts, lights), its tour entry (camera, facts, hours) and its
  map exclusion (the outlines the converter must leave out).
- **`sights/index.js`**: the registry, the list of ids. `sections.js` holds only the tour order; `city.js` builds the
  map, river, bridges and traffic and only calls each sight's `build` and `update`.
- **The converter** collects HAND_LL from the sights' `handLL`. The lead runs it once when the sights are in (it is
  the single writer of the data file); builder agents never run it.
- **`?only=<id>`** loads one sight with its surroundings, so each builder checks its own sight quickly in its own
  browser tab without rendering the whole city.
- **Ownership**: each builder agent edits only its `sights/<id>.js` (and its textures under `tex/`). The lead owns
  `kit.js`, the registry, the tour order and the converter run; a builder that needs a new helper asks for it or
  keeps it local in its sight file.

## 1. The research brief (copy, fill in the sight)

> Research <sight>, <city> (<architect>, <years>) for a hand-built three.js model in 1 m units. Write markdown
> (≤ 250 lines) to `<scratchpad>/research_<id>.md` and download 8–12 Wikimedia Commons photos (1280 px thumbnails via
> upload.wikimedia.org) to `<scratchpad>/imgs_<id>/<id>00.jpg...`, listing what each shows: the whole from several
> sides, the main facade close, the roof/top close, details (portal, windows, ornaments), aerial, night.
> Numbers with a source per number (Wikipedia in the local language and English, official site, heritage listing,
> building surveys, Skyscrapercenter for towers); mark photo estimates EST:
> - plan dimensions and outline, orientation; every stage/storey with its height; roof form and heights to the top;
> - facade order: bays, window form and count, pilasters/columns, cornices, parapets, materials and colours;
> - towers, domes, spires: diameters, stages, lantern, finial; the colour of the copper/lead/tiles;
> - where the sculptures, clocks, inscriptions and lights really are;
> - night lighting (floodlit? which parts? colour);
> - live data worth showing: opening hours, chimes, events, seasons;
> - OSM: way/relation ids and lat/lon outlines of the building and every building:part (Overpass; if Overpass fails,
>   api.openstreetmap.org/api/0.6/map?bbox=...).
> Report back a short summary.

Point out to the subagent what you already know is wrong in the brief once a result contradicts it (22 Bishopsgate:
the brief said "shingled glass", research found flush panels).

## 2. Build each sight by hand

1. Take it out of the map: `HAND_LL` / `HAND_ID` in the converter, rerun it in the background (about 4 minutes).
2. Build it in its own `sights/<id>.js` (see 0b) from the research numbers and the photos (look at them):
   - extrusions of the real outline;
   - lathes for domes and spires;
   - boxes and cylinders for orders, cornices, balustrades;
   - canvas for inscriptions, dials, signs.
   The helpers from London/Dresden `city.js` (Build, lancet, win, archWallS, pyramidRoof, figure, towerGlass...) carry
   over into the city's `kit.js`.
3. **Textures for every sight, generated**: `python tools/osm/gentex.py <scratchpad>/tex <name> "<prompt>"`, look at the
   seeds, `--pick` one into `<city>/tex/`. Typical set per city: the local stone (sandstone, limestone, brick),
   roof copper/lead/slate/tiles, the glass of each tower. Soften noisy ones (contrast, tile size 4–6 m).
4. **Night**: lit windows (warm, not all), floodlit stone, lamps, glowing domes kept subtle.
5. **Live**: clocks, chimes, opening hours, markets, river level, all from `Date.now()` on every frame.
6. **Camera**: the section frames the whole sight; wait about 25 s after load before judging (the camera flies in).

## 3. Check before showing

- Every section `?grab&pin&focus=N&t=<ISO>` by day and at night. Close up from two sides: floating parts, open walls,
  z-fighting, leftover map blocks, overlaps.
- The section order is `SECTIONS` in `sections.js`. Get the index→id list in the page with
  `(await import('/cities/<city>/sections.js')).SECTIONS.map((s, i) => i + ':' + s.id)`.
- No console errors. `node --check` after each JS edit.
- Then show the user and commit only after approval.

## Work split that worked (Dec 2026)

- **Research:** all sights at once in background subagents.
- **Building (London/Dresden):** one builder per city file (two builders never edit the same `city.js`), each in its
  own browser tab. Builders ran in sequence through their sights and picked up research files as they arrived.
- **Building (from the next city on):** one builder agent per sight or group of sights, in parallel, each on its own
  `sights/<id>.js` and its own browser tab with `?only=<id>` (see 0b).
- **Image generation:** only one script at a time across all builders.

## Real trains (London: King's Cross and St Pancras)

- `fetch_rails.py` (tracks, platforms), `timetable_build.py` (GTFS -> raw calls), `trains.py` (-> `data/trains.json`); the usage is
  at the top of each. `trains.js` runs the day from it, `city.js` moves the cars, the station boards and the HUD print it.
- **The timetable ends on 17 March 2027**: rebuild `trains.json` before that date (the HUD then says it has expired).
- A flight through a hall: `cam.path` (seconds, position, look-at), `cam.near` and `shadow` in `sections.js`. Begin and end it outdoors.
- **Sources:** KGX and STP come from Rail Delivery Group data, whose licence restricts passing it on; Eurostar is Licence Ouverte 2.0.
  The user decided on 2026-12-22 to ship `trains.json` in the repo and the app anyway. Keep the credit in its `note`. An open
  replacement would be Network Rail's SCHEDULE feed (needs an account).
