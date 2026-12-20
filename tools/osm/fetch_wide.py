import sys, time, requests
URL = 'https://overpass-api.de/api/interpreter'
HDR = {'User-Agent': 'wallpaper-builder/1.0 (one-off map extract)'}
S, W, N, E = 51.462, -0.215, 51.535, -0.025
q = f"""[out:json][timeout:300][bbox:{S},{W},{N},{E}];
( way["leisure"="park"]; relation["leisure"="park"]; way["natural"="water"]["water"!="river"]; relation["natural"="water"]["water"!="river"];
  way["landuse"~"grass|cemetery|recreation_ground"]; way["leisure"~"garden|common"]; relation["leisure"~"garden|common"]; );
out body geom;"""
for attempt in range(6):
    try:
        r = requests.post(URL, data={'data': q}, headers=HDR, timeout=400)
    except Exception as ex:
        print('err', ex); time.sleep(30); continue
    if r.status_code == 200:
        open('wide.json', 'w', encoding='utf-8').write(r.text); print('wide.json', len(r.text)); sys.exit(0)
    print('status', r.status_code); time.sleep(40)
sys.exit(1)
