"""The timetable of King's Cross and St Pancras for Mocha London: data/trains.json.

    python -I tools/osm/timetable_build.py <gb gtfs dir> <eurostar gtfs dir> <raw.json>     # the scheduled calls (sources there)
    python tools/osm/trains.py <raw.json> <wallpaper dir> <rails_kingsx.json>          # the last from fetch_rails.py

Packs the scheduled arrivals and departures into small arrays. Nothing is added here: what runs empty between two
scheduled trains is worked out in trains.js. Thameslink's through trains stop in the low-level station (platforms A and B),
out of sight, and are left out. A platform without a number (Eurostar publishes none) stays null.

  first, days     the first service day (YYYYMMDD) and how many follow
  runs            strings of one character per day, 1 = runs; ops, places: names
  tracks          "station:platform" -> the way of its trains from the stop at the buffers out to the tunnel or the map's
                  edge, in the wallpaper's frame (metres); plats: the platforms' outlines
  s               [station (0 KGX, 1 STP, 2 Eurostar), 0 arrives / 1 departs, minute of the service day, platform, half
                  ('' whole, F front, R rear), op, the other end, run (, Eurostar's trip id)]
"""
import heapq, json, math, os, re, sys
import kxfix

raw, out = json.load(open(sys.argv[1], encoding='utf-8')), sys.argv[2]
M = raw['meta']
runs, ops, places = {}, {}, {}
idx = lambda d, k: d.setdefault(k, len(d))
ST = {'KGX': 0, 'STP': 1, 'SPX': 2}
rows, seen, ids = [], set(), {}
for s in raw['services']:
    if s['kind'] == 'through' or s['plat'] in ('A', 'B'): continue
    arr = s['kind'] == 'arr'
    m = re.fullmatch(r'(\d+)([FR]?)', s['plat'] or '')
    row = [ST[s['st']], 0 if arr else 1, s['arr'] if arr else s['dep'], int(m[1]) if m else None, m[2] if m else '',
           idx(ops, s['op']), idx(places, s['origin'] if arr else s['dest']), idx(runs, s['run'])]
    if tuple(row) in seen: continue     # the same train filed twice
    seen.add(tuple(row)); rows.append(row)
    if s['st'] == 'SPX': ids[tuple(row)] = s['trip']
rows.sort(key=lambda r: (r[0], r[2], r[1]))
for row in rows:
    if tuple(row) in ids: row.append(ids[tuple(row)])     # Eurostar only: the trip id, for its live feed (trains.js)
D = {'note': 'Scheduled trains; ' + M['attribution'], 'first': M['first_day'], 'days': M['days'],
     'runs': list(runs), 'ops': list(ops), 'places': list(places), 's': rows}

# ---- the tracks: from each platform's stopping point the shortest way out along the rails, never round a sharp corner
LAT0, LON0, TH = 51.50073, -0.12463, math.radians(7)      # the same frame as westminster.py
KX, KZ = math.cos(math.radians(LAT0)) * 111320, 110540
def loc(p):
    x, z = (p['lon'] - LON0) * KX - 3.9, -(p['lat'] - LAT0) * KZ - 3.3
    return (round(x * math.cos(TH) + z * math.sin(TH), 2), round(-x * math.sin(TH) + z * math.cos(TH), 2))
E = json.load(open(sys.argv[3], encoding='utf-8'))['elements']
nb, stops, plats, surf = {}, {}, {}, {}
for e in E:
    t = e.get('tags', {})
    if e['type'] == 'node':
        if t.get('ref') and t['ref'].isdigit(): stops.setdefault(loc(e), t['ref'])
        continue
    c = [loc(p) for p in e['geometry'] if p]
    if t.get('railway') == 'platform':
        if (float(t.get('layer', 0)) >= 0) and t.get('ref'): plats.setdefault((0 if c[0][0] > -425 else 1, t['ref']), c)
    elif 'Thameslink' not in t.get('name', '') and float(t.get('layer', 0)) >= -1:
        for a, b in zip(c, c[1:]):
            if a != b: nb.setdefault(a, set()).add(b); nb.setdefault(b, set()).add(a)
def turn(a, b, c):
    u, v = (b[0] - a[0], b[1] - a[1]), (c[0] - b[0], c[1] - b[1])
    return math.degrees(math.acos(max(-1, min(1, (u[0] * v[0] + u[1] * v[1]) / (math.hypot(*u) * math.hypot(*v))))))
def route(start, out_z):
    pq, done, k = [(0, 0, start, None, (start,))], set(), 0
    while pq:
        d, _, n, prev, way = heapq.heappop(pq)
        if (prev, n) in done: continue
        done.add((prev, n))
        if n[1] < out_z: return d, way
        for m in nb.get(n, ()):
            if m == prev or prev is None and m[1] > n[1] or prev is not None and turn(prev, n, m) > 20: continue
            k += 1; heapq.heappush(pq, (d + math.dist(n, m), k, m, n, way + (m,)))
    return None
tracks = {}
for n, ref in stops.items():
    if n not in nb or n[1] > -3200 or n[1] < -3700: continue
    st = 0 if n[0] > -425 else 1 if int(ref) < 5 or int(ref) > 10 else 2
    for out_z in ((-4200, -3860) if st == 0 else (-3900, -3860, -3780, -3700)):
        r = route(n, out_z)
        if r: break
    print('track', st, ref, n, 'to', r and (round(r[0]), r[1][-1]))
    if r: tracks[f'{st}:{ref}'] = [list(p) for p in r[1]]
# tracks that stop short in the map (a missing piece in the throat) go on along the one that reaches furthest
long = min((t for k, t in tracks.items() if k[0] == '1' and int(k[2:]) < 5), key=lambda t: t[-1][1])
for k, t in tracks.items():
    if k[0] == '1' and int(k[2:]) < 5 and t[-1][1] > long[-1][1] + 20: t += [p for p in long if p[1] < t[-1][1] - 40]
def straight(c):             # King's Cross as measured, not as drawn (kxfix.py); a point every 8 m where the correction changes
    o = [c[0]]
    for a, b in zip(c, c[1:]):
        n = max(1, math.ceil(math.dist(a, b) / 8)); o += [[a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n] for i in range(1, n + 1)]
    return [[round(v, 2) for v in kxfix.fix(*p)] for p in o]
tracks = {k: straight(t) if k[0] == '0' else t for k, t in tracks.items()}
D['tracks'] = tracks
D['plats'] = [[st, ref, straight(c) if st == 0 else [list(p) for p in c]] for (st, ref), c in sorted(plats.items())]
print('platforms', [(p[0], p[1]) for p in D['plats']])
fn = os.path.join(out, 'data', 'trains.json')
json.dump(D, open(fn, 'w', encoding='utf-8', newline=''), ensure_ascii=False, separators=(',', ':'))
print(len(rows), 'calls', len(runs), 'run patterns', len(ops), 'operators', len(places), 'places', round(os.path.getsize(fn) / 1024), 'KB')
print('operators', list(ops)); print('places', sorted(places))
