import sys, time, requests
URL = 'https://overpass-api.de/api/interpreter'
HDR = {'User-Agent': 'wallpaper-builder/1.0 (one-off map extract)'}
S, W, N, E = 51.462, -0.215, 51.535, -0.025
q = f"""[out:json][timeout:300][bbox:{S},{W},{N},{E}];
(
  way["building"](if: is_number(t["height"]) && number(t["height"]) >= 40);
  way["building"](if: is_number(t["building:levels"]) && number(t["building:levels"]) >= 12);
  relation["building"](if: is_number(t["height"]) && number(t["height"]) >= 40);
  way["building:part"](if: is_number(t["height"]) && number(t["height"]) >= 40);
  relation["building:part"](if: is_number(t["height"]) && number(t["height"]) >= 40);
);
out body geom;"""
for attempt in range(6):
    try:
        r = requests.post(URL, data={'data': q}, headers=HDR, timeout=400)
    except Exception as ex:
        print('err', ex); time.sleep(30); continue
    if r.status_code == 200:
        open('tall.json', 'w', encoding='utf-8').write(r.text); print('tall.json', len(r.text)); sys.exit(0)
    print('status', r.status_code); time.sleep(40)
sys.exit(1)
