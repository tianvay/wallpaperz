"""The railway at King's Cross and St Pancras from OpenStreetMap: tracks, platforms and stopping points -> rails_kingsx.json
(run in the cache folder of westminster.py)."""
import sys, time, requests
HDR = {'User-Agent': 'wallpaper-builder/1.0 (one-off map extract)'}
q = """[out:json][timeout:120][bbox:51.5285,-0.1330,51.5385,-0.1185];
( way["railway"="rail"]; way["railway"="platform"]; node["railway"~"^(stop|buffer_stop)$"]; node["public_transport"="stop_position"]; );
out body geom;"""
for url in ('https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter') * 2:
    try: r = requests.post(url, data={'data': q}, headers=HDR, timeout=150)
    except Exception as ex: print('err', ex); continue
    if r.status_code == 200 and r.text.lstrip().startswith('{'):
        open('rails_kingsx.json', 'w', encoding='utf-8').write(r.text); print('rails_kingsx.json', len(r.text)); sys.exit(0)
    print('status', r.status_code); time.sleep(10)
sys.exit(1)
