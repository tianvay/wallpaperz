"""Build timetable_raw.json (KGX, STP, SPX) from two published GTFS files.
Usage: python -I timetable_build.py <dir gb-transit gtfs> <dir eurostar gtfs> <out.json>
GB:  https://github.com/planarnetwork/gb-transit/releases/latest/download/gtfs-national-rail-only.zip
ES:  https://integration-storage.dm.eurostar.com/gtfs-prod/gtfs_static_commercial_v2.zip
Nothing is invented: every row is a scheduled call in those files; platform null = none published.
"""
import csv, json, sys, os
from datetime import date, timedelta
gb, es, out = sys.argv[1:4]
def rd(d, f): return csv.DictReader(open(os.path.join(d, f), encoding='utf-8-sig', newline=''))
def ymd(s): return date(int(s[:4]), int(s[4:6]), int(s[6:]))
def key(d): return d.strftime('%Y%m%d')
def mins(t):
    h, m, s = t.split(':'); return int(h) * 60 + int(m)

def load(d, want, start, end):
    """want: stop_id -> station code. Returns events with the service days they run."""
    stops = {r['stop_id']: r for r in rd(d, 'stops.txt')}
    ag = {r['agency_id']: r['agency_name'] for r in rd(d, 'agency.txt')}
    routes = {r['route_id']: r for r in rd(d, 'routes.txt')}
    trips = {r['trip_id']: r for r in rd(d, 'trips.txt')}
    first, last, hits = {}, {}, []
    for r in rd(d, 'stop_times.txt'):
        t, q = r['trip_id'], int(r['stop_sequence'])
        c = (q, r['stop_id'], r['arrival_time'], r['departure_time'], r['pickup_type'], r['drop_off_type'])
        if t not in first or q < first[t][0]: first[t] = c
        if t not in last or q > last[t][0]: last[t] = c
        if want(stops[r['stop_id']]): hits.append((t, c))
    days = {}
    if os.path.exists(os.path.join(d, 'calendar.txt')):
        W = 'monday tuesday wednesday thursday friday saturday sunday'.split()
        for r in rd(d, 'calendar.txt'):
            a, b = max(start, ymd(r['start_date'])), min(end, ymd(r['end_date'])); s = set()
            while a <= b:
                if r[W[a.weekday()]] == '1': s.add(key(a))
                a += timedelta(1)
            days[r['service_id']] = s
    for r in rd(d, 'calendar_dates.txt'):
        s = days.setdefault(r['service_id'], set())
        if r['exception_type'] == '1':
            if key(start) <= r['date'] <= key(end): s.add(r['date'])
        else: s.discard(r['date'])
    ev = []
    for t, c in hits:
        tr = trips[t]; rt = routes[tr['route_id']]; run = days.get(tr['service_id'], set())
        if not run or rt['route_type'] != '2': continue        # rail only, no replacement buses
        isf, isl = first[t][0] == c[0], last[t][0] == c[0]
        ev.append(dict(st=want(stops[c[1]]), kind='dep' if isf else 'arr' if isl else 'through',
            arr=None if isf else mins(c[2]), dep=None if isl else mins(c[3]),
            plat=stops[c[1]].get('platform_code') or None, op=ag[rt['agency_id']],
            origin=stops[first[t][1]]['stop_name'].split(' Platform ')[0],
            dest=stops[last[t][1]]['stop_name'].split(' Platform ')[0],
            no=tr['trip_short_name'], trip=t, days=run))
    return ev

fi = next(rd(gb, 'feed_info.txt'))
g0, g1 = ymd(fi['feed_start_date']), ymd(fi['feed_end_date'])
e_dates = sorted(r['date'] for r in rd(es, 'calendar_dates.txt'))
e0, e1 = ymd(e_dates[0]), ymd(e_dates[-1])
ev = load(gb, lambda s: {'KGX': 'KGX', 'STP': 'STP'}.get(s['stop_code']) if s['location_type'] == '0' else None, g0, g1)
ev += load(es, lambda s: 'SPX' if s['stop_id'].startswith('st_pancras_international') else None, e0, e1)
start = max(g0, e0); end = min(g1, e1); n = (end - start).days + 1
alld = [key(start + timedelta(i)) for i in range(n)]
ev = [e for e in ev if any(d in e['days'] for d in alld)]
ev.sort(key=lambda e: (e['st'], e['arr'] if e['arr'] is not None else e['dep'], e['trip']))
for e in ev: e['run'] = ''.join('1' if d in e['days'] else '0' for d in alld); del e['days']
json.dump(dict(meta=dict(first_day=alld[0], last_day=alld[-1], days=n,
    gb_feed=fi['feed_version'], gb_window=[key(g0), key(g1)], eurostar_window=[key(e0), key(e1)],
    times='minutes after 00:00 Europe/London of the service day (may exceed 1440)',
    run='one character per day from first_day: 1 = runs', kind='dep = starts here, arr = ends here, through = calls',
    attribution='Rail Delivery Group (RSP data licence), DfT NaPTAN (OGL v3.0), National Rail Enquiries Knowledgebase, via planarnetwork/gb-transit; Eurostar, Licence Ouverte 2.0'),
    services=ev), open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
from collections import Counter
print(alld[0], alld[-1], 'services', len(ev), 'bytes', os.path.getsize(out))
for i, d in enumerate(alld):
    if i < 24 or i % 14 == 0:
        c = Counter((e['st'], e['kind']) for e in ev if e['run'][i] == '1')
        print(d, ymd(d).strftime('%a'), ' '.join(f'{a}/{b}:{v}' for (a, b), v in sorted(c.items())))
i = alld.index('20270112')
for st in 'KGX', 'STP', 'SPX':
    day = [e for e in ev if e['st'] == st and e['run'][i] == '1']
    print(st, Counter(e['op'] for e in day), 'platforms', Counter(e['plat'] for e in day))
    for e in day[60:66]: print('  ', e['kind'], e['arr'], e['dep'], e['plat'], e['op'], e['origin'], '->', e['dest'], e['no'])
