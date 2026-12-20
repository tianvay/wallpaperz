import sys, time, requests
URL = 'https://overpass-api.de/api/interpreter'
HDR = {'User-Agent': 'wallpaper-builder/1.0 (one-off map extract)'}
S, W, N, E = 51.462, -0.215, 51.535, -0.025
q = f"""[out:json][timeout:300][bbox:{S},{W},{N},{E}];
( way["bridge"]["highway"~"^(trunk|primary|secondary|tertiary|footway|pedestrian|cycleway)$"]["layer"];
  way["bridge"]["railway"~"^(rail|light_rail|subway)$"]; way["man_made"="bridge"]; );
out body geom;"""
for attempt in range(6):
    try:
        r = requests.post(URL, data={'data': q}, headers=HDR, timeout=400)
    except Exception as ex:
        print('err', ex); time.sleep(30); continue
    if r.status_code == 200:
        open('bridges.json', 'w', encoding='utf-8').write(r.text); print('bridges.json', len(r.text)); sys.exit(0)
    print('status', r.status_code); time.sleep(40)
sys.exit(1)
