import json, sys, time, requests
URL = 'https://overpass-api.de/api/interpreter'
HDR = {'User-Agent': 'wallpaper-builder/1.0 (one-off map extract)'}

MIRRORS = [URL, 'https://overpass.private.coffee/api/interpreter']
def run(q, out):
    for attempt in range(6):
        try: r = requests.post(MIRRORS[attempt % len(MIRRORS)], data={'data': q}, headers=HDR, timeout=400)
        except requests.RequestException as e: print('error', e); time.sleep(10); continue
        if r.status_code == 200 and r.text.lstrip().startswith('{'):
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
ONLY = [a for a in sys.argv[1:] if a.startswith('--')]   # --city or --tower: fetch just that area
if not ONLY: run(detail, 'detail.json')
time.sleep(5)
# a second detailed area: the City round 22 Bishopsgate (Bank, Leadenhall, the Gherkin, Liverpool Street)
S3, W3, N3, E3 = 51.5080, -0.0950, 51.5195, -0.0730
if not ONLY or '--city' in ONLY: run(detail.replace(f'[bbox:{S},{W},{N},{E}]', f'[bbox:{S3},{W3},{N3},{E3}]'), 'detail_city.json')
time.sleep(5)
# a third: Tower Bridge and the Tower of London
S4, W4, N4, E4 = 51.5010, -0.0840, 51.5082, -0.0690
if not ONLY or '--tower' in ONLY: run(detail.replace(f'[bbox:{S},{W},{N},{E}]', f'[bbox:{S4},{W4},{N4},{E4}]'), 'detail_tower.json')
# more areas for the landmarks: Soho round Piccadilly Circus (Fallow, Kawan), the South Bank and the western City
# (St Paul's, Tate Modern, the Globe, the Shard), Vauxhall (the MI6 building), and
# King's Cross with St Pancras
for flag, (s5, w5, n5, e5), out in [('--soho', (51.5090, -0.1420, 51.5140, -0.1250), 'detail_soho.json'),
                                    ('--bank', (51.5000, -0.1090, 51.5160, -0.0835), 'detail_bank.json'),
                                    ('--vaux', (51.4840, -0.1300, 51.4920, -0.1170), 'detail_vaux.json'),
                                    ('--kingsx', (51.5275, -0.1310, 51.5360, -0.1185), 'detail_kingsx.json')]:
    if not ONLY or flag in ONLY:
        time.sleep(5); run(detail.replace(f'[bbox:{S},{W},{N},{E}]', f'[bbox:{s5},{w5},{n5},{e5}]'), out)
if not ONLY: run(river, 'river.json')
