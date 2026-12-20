"""Overpass extracts for Mocha Dresden (data (c) OpenStreetMap contributors, ODbL).

usage: python fetch_dresden.py <cache dir> [--alt] [--ost] [--nord] [--river] [--green]
Writes detail_alt.json (the Altstadt, the Neustadt bank and the Ostra-Gehege up to the Yenidze), detail_ost.json
(Johannstadt, Blasewitz and Loschwitz with the Blaues Wunder), river.json (the Elbe) and green.json (the Elbwiesen,
parks and woods over the whole model) into the cache folder.
"""
import os, sys, time, requests

HDR = {'User-Agent': 'wallpaper-builder/1.0 (one-off map extract)'}
MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
CACHE = sys.argv[1]
ONLY = [a for a in sys.argv[2:] if a.startswith('--')]
os.makedirs(CACHE, exist_ok=True)

def run(q, out):
    for attempt in range(12):
        try: r = requests.post(MIRRORS[attempt % len(MIRRORS)], data={'data': q}, headers=HDR, timeout=400)
        except requests.RequestException as e: print('error', e); time.sleep(10); continue
        if r.status_code == 200 and r.text.lstrip().startswith('{'):
            open(os.path.join(CACHE, out), 'w', encoding='utf-8').write(r.text); print(out, len(r.text)); return
        print('status', r.status_code, MIRRORS[attempt % len(MIRRORS)], r.text[:80].replace('\n', ' ')); time.sleep(20 + 10 * attempt)
    sys.exit(1)

DETAIL = """[out:json][timeout:300][bbox:{S},{W},{N},{E}];
(
  way["building"]; relation["building"];
  way["building:part"]; relation["building:part"];
  way["highway"];
  way["leisure"~"park|garden|pitch"]; relation["leisure"~"park|garden"];
  way["landuse"~"grass|recreation_ground|meadow"];
  node["natural"="tree"];
  way["man_made"~"bridge|pier"]; way["railway"~"rail|light_rail|tram"];
  way["amenity"="parking"];
);
out body geom;"""
# the boxes must match ALT and OST in tools/osm/dresden.py
AREAS = {'--alt': ((51.0420, 13.7180, 51.0610, 13.7600), 'detail_alt.json'),
         '--ost': ((51.0420, 13.7600, 51.0620, 13.8230), 'detail_ost.json'),
         '--nord': ((51.0600, 13.7400, 51.0720, 13.8230), 'detail_nord.json')}   # the Neustadt's east, the Waldschlößchen and the Loschwitz slopes
for flag, ((S, W, N, E), out) in AREAS.items():
    if not ONLY or flag in ONLY:
        run(DETAIL.format(S=S, W=W, N=N, E=E), out); time.sleep(5)
S2, W2, N2, E2 = 51.020, 13.660, 51.085, 13.880
if not ONLY or '--river' in ONLY:
    run(f"""[out:json][timeout:300][bbox:{S2},{W2},{N2},{E2}];
( way["natural"="water"]["water"="river"]; relation["natural"="water"]["water"="river"]; way["waterway"="riverbank"]; relation["waterway"="riverbank"]; );
out body geom;""", 'river.json'); time.sleep(5)
if not ONLY or '--green' in ONLY:
    run(f"""[out:json][timeout:300][bbox:{S2},{W2},{N2},{E2}];
( way["leisure"="park"]; relation["leisure"="park"]; way["landuse"~"meadow|grass|forest|recreation_ground|allotments|cemetery"];
  relation["landuse"~"meadow|forest"]; way["natural"~"wood|grassland|scrub"]; relation["natural"="wood"];
  way["natural"="water"]["water"!="river"]; );
out body geom;""", 'green.json')
