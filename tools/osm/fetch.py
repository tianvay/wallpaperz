import json, sys, time, requests
URL = 'https://overpass-api.de/api/interpreter'
HDR = {'User-Agent': 'wallpaper-builder/1.0 (one-off map extract)'}

def run(q, out):
    for attempt in range(4):
        r = requests.post(URL, data={'data': q}, headers=HDR, timeout=400)
        if r.status_code == 200:
            open(out, 'w', encoding='utf-8').write(r.text); print(out, len(r.text)); return
        print('status', r.status_code, r.text[:200]); time.sleep(30)
    sys.exit(1)

# the detailed area round the tower (about 2.2 x 2.0 km)
S, W, N, E = 51.4915, -0.1400, 51.5095, -0.1085
detail = f"""[out:json][timeout:300][bbox:{S},{W},{N},{E}];
(
  way["building"]; relation["building"];
  way["building:part"]; relation["building:part"];
  way["highway"];
  way["leisure"~"park|garden|pitch"]; relation["leisure"~"park|garden"];
  way["landuse"~"grass|recreation_ground"];
  node["natural"="tree"];
  way["man_made"~"bridge|pier"]; way["railway"~"rail|light_rail"];
  way["amenity"="parking"];
);
out body geom;"""
# the river over a wider area, for the water and to keep filler buildings out of it
S2, W2, N2, E2 = 51.465, -0.19, 51.525, -0.055
river = f"""[out:json][timeout:300][bbox:{S2},{W2},{N2},{E2}];
( way["natural"="water"]["water"="river"]; relation["natural"="water"]["water"="river"]; way["waterway"="riverbank"]; relation["waterway"="riverbank"]; );
out body geom;"""
run(detail, 'detail.json')
time.sleep(5)
run(river, 'river.json')
