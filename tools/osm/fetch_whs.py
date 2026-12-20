"""Fetch the outline of the UNESCO World Heritage Site 'Palace of Westminster and Westminster Abbey including
Saint Margaret's Church' (OSM relation 9346124) into <cache dir>/whs.json. Usage: python fetch_whs.py <cache dir>"""
import json, sys, time, urllib.request, urllib.parse
Q = '[out:json][timeout:90];relation(9346124);out geom;'
for url in ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'] * 3:
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, urllib.parse.urlencode({'data': Q}).encode(), {'User-Agent': 'wallpaper-osm-tool'}), timeout=120)
        d = json.load(r); break
    except Exception as e:
        print('retry', url, e); time.sleep(5)
json.dump(d, open(sys.argv[1] + '/whs.json', 'w', encoding='utf-8'))
print('members', len(d['elements'][0]['members']))
