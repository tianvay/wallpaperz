"""Westminster for Mocha Big Ben, from OpenStreetMap (data (c) OpenStreetMap contributors, ODbL).

Reads the Overpass extracts in a cache folder (detail.json, river.json, tall.json, wide.json, bridges.json; see the
fetch_*.py next to this file) and writes data/westminster.bin + data/westminster.json into the wallpaper:
the ground as one planar partition (land, roads, pavements, grass: no two surfaces overlap, so nothing can z-fight),
the embankment walls along the real river edge, every building extruded with its roof shape, the Palace of Westminster
with buttresses, parapets and pinnacles, trees, lamps, bridges, traffic routes, and filler blocks for the city beyond.

Everything is written in the wallpaper's Westminster frame (WEST in city.js): origin at the Elizabeth Tower, turned by
THETA so that the tower's faces lie along the axes (local -z points 7 degrees east of true north, along the river front).

usage: python westminster.py <cache dir> <wallpaper dir>
"""
import json, re, math, struct, sys, os, random
import numpy as np
import shapely
from shapely.geometry import Polygon, MultiPolygon, LineString, MultiLineString, Point, box, mapping
from shapely.ops import polygonize, unary_union, split, linemerge, nearest_points
from shapely import affinity
import kxfix
from shapely.geometry.polygon import orient

CACHE, OUT = sys.argv[1], sys.argv[2]
LAT0, LON0 = 51.50073, -0.12463
KX, KZ = math.cos(math.radians(LAT0)) * 111320, 110540
TOWER = (3.9, 3.3)          # the tower's centroid in the raw frame (metres east, south of LAT0/LON0)
THETA = math.radians(7.0)   # the palace front's bearing
C, S = math.cos(THETA), math.sin(THETA)
WATER_Y = -5.4              # the water surface (RIVER.y + 0.6 in city.js)
rnd = random.Random(7)

def loc(lon, lat):
    x, z = (lon - LON0) * KX - TOWER[0], -(lat - LAT0) * KZ - TOWER[1]
    return (x * C + z * S, -x * S + z * C)
def bearing_vec(deg):       # a compass bearing as a local direction
    x, z = math.sin(math.radians(deg)), -math.cos(math.radians(deg))
    return (x * C + z * S, -x * S + z * C)

def load(name):
    p = os.path.join(CACHE, name)
    return json.load(open(p, encoding='utf-8'))['elements'] if os.path.exists(p) else []

def way_coords(e): return [loc(p['lon'], p['lat']) for p in e.get('geometry', []) if p]
def to_geom(e):
    """polygon (or None) of a closed way or a multipolygon relation"""
    try:
        if e['type'] == 'way':
            c = way_coords(e)
            if len(c) < 4 or c[0] != c[-1]: return None
            p = Polygon(c)
            return p if p.is_valid else p.buffer(0)
        outer = [LineString([loc(q['lon'], q['lat']) for q in m['geometry'] if q]) for m in e.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
        inner = [LineString([loc(q['lon'], q['lat']) for q in m['geometry'] if q]) for m in e.get('members', []) if m.get('role') == 'inner' and m.get('geometry')]
        po = unary_union(list(polygonize(linemerge(outer)))) if outer else None
        if po is None or po.is_empty: return None
        if inner:
            pi = unary_union(list(polygonize(linemerge(inner))))
            po = po.difference(pi)
        return po
    except Exception:
        return None

def polys(g):
    if g is None or g.is_empty: return []
    if isinstance(g, Polygon): return [g]
    if isinstance(g, MultiPolygon): return list(g.geoms)
    return [p for p in getattr(g, 'geoms', []) if isinstance(p, Polygon)]

def num(v, d=None):
    if v is None: return d
    try: return float(str(v).replace('m', '').replace(',', '.').strip().split(';')[0])
    except ValueError: return d

# ---------------------------------------------------------------------------------------------- colours (Mocha)
def hx(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)
PAL = {k: hx(v) for k, v in dict(crust='11111b', mantle='181825', base='1e1e2e', s0='313244', s1='45475a', s2='585b70', o0='6c7086',
       o1='7f849c', o2='9399b2', sub0='a6adc8', text='cdd6f4', lav='b4befe', blue='89b4fa', sky='89dceb', teal='94e2d5', green='a6e3a1',
       yellow='f9e2af', peach='fab387', maroon='eba0ac', red='f38ba8', mauve='cba6f7', rose='f5e0dc', flam='f2cdcd').items()}
def mx(a, b, t): return (a if isinstance(a, np.ndarray) else PAL[a]) * (1 - t) + (b if isinstance(b, np.ndarray) else PAL[b]) * t
STONE = mx(mx('text', 'rose', 0.45), 'yellow', 0.1)            # the tower's stone, for the palace too
PAL_ROOF = mx(mx('s0', 'blue', 0.12), 'o0', 0.25)               # the palace's cast-iron roofs
NAMED = {'grey': '808080', 'gray': '808080', 'white': 'f0f0f0', 'black': '202020', 'red': 'b04030', 'brown': '7a5230', 'yellow': 'e0c060',
         'beige': 'd8c8a0', 'green': '507050', 'blue': '506080', 'silver': 'b0b0b8', 'orange': 'c07030', 'tan': 'c8a878', 'cream': 'efe4c8'}
def tagcol(v):
    if not v: return None
    v = v.strip().lower()
    if v.startswith('#') and len(v) in (4, 7):
        if len(v) == 4: v = '#' + ''.join(ch * 2 for ch in v[1:])
        return hx(v)
    return hx(NAMED[v]) if v in NAMED else None
def mochafy(c, t=0.55):     # pull a real colour into the palette: keep its lightness, trade its hue for the palette's
    lum = c.mean() / 255
    base = mx(mx('s1', 'o1', lum), 'text', max(0, lum - 0.55) * 1.2)
    return base * t + (base * 0.5 + c * 0.5) * (1 - t)

# ---------------------------------------------------------------------------------------------- mesh writer
class Mesh:
    """non-indexed triangles: position (f32 x3), uv (i16 x2, 1/8 m), colour + kind (u8 x4, sRGB)"""
    def __init__(s): s.p, s.uv, s.c = [], [], []
    def tri(s, a, b, c, col, kind, uva=(0, 0), uvb=(0, 0), uvc=(0, 0), up=None):
        if up is not None:      # wind so that the face looks along `up`
            n = np.cross(np.subtract(b, a), np.subtract(c, a))
            if np.dot(n, up) < 0: b, c, uvb, uvc = c, b, uvc, uvb
        s.p += [a, b, c]; s.uv += [uva, uvb, uvc]; cc = (int(col[0]), int(col[1]), int(col[2]), kind); s.c += [cc, cc, cc]
    def quad(s, a, b, c, d, col, kind, uvs=None, out=None):
        uvs = uvs or [(0, 0)] * 4
        s.tri(a, b, c, col, kind, uvs[0], uvs[1], uvs[2], up=out); s.tri(a, c, d, col, kind, uvs[0], uvs[2], uvs[3], up=out)
    def box(s, cx, y0, cz, w, h, d, col, kind, ry=0.0, top=True):
        cr, sr = math.cos(ry), math.sin(ry)
        def P(x, y, z): return (cx + x * cr + z * sr, y, cz - x * sr + z * cr)
        hw, hd = w / 2, d / 2
        cs = [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)]
        for i in range(4):
            (x0, z0), (x1, z1) = cs[i], cs[(i + 1) % 4]
            a, b = P(x0, y0, z0), P(x1, y0, z1); c, d = P(x1, y0 + h, z1), P(x0, y0 + h, z0)
            mxm, mzm = (x0 + x1) / 2, (z0 + z1) / 2
            out = (mxm * cr + mzm * sr, 0, -mxm * sr + mzm * cr)
            L = math.hypot(x1 - x0, z1 - z0)
            s.quad(a, b, c, d, col, kind, [(0, y0), (L, y0), (L, y0 + h), (0, y0 + h)], out)
        if top: s.quad(P(-hw, y0 + h, -hd), P(hw, y0 + h, -hd), P(hw, y0 + h, hd), P(-hw, y0 + h, hd), col, kind, None, (0, 1, 0))
    def pyramid(s, cx, y0, cz, w, h, col, kind, ry=0.0, sides=4):
        apex = (cx, y0 + h, cz)
        for i in range(sides):
            a0, a1 = ry + math.pi / sides + i * 2 * math.pi / sides, ry + math.pi / sides + (i + 1) * 2 * math.pi / sides
            r = w / 2 / math.cos(math.pi / sides)
            pa, pb = (cx + r * math.cos(a0), y0, cz + r * math.sin(a0)), (cx + r * math.cos(a1), y0, cz + r * math.sin(a1))
            out = (math.cos((a0 + a1) / 2), 0.3, math.sin((a0 + a1) / 2))
            s.tri(pa, pb, apex, col, kind, up=out)
    def count(s): return len(s.p)

def tris_of(poly):
    """constrained Delaunay triangles of a polygon, as lists of (x, z)"""
    out = []
    for p in polys(poly):
        if p.area < 0.05: continue
        try:
            t = shapely.constrained_delaunay_triangles(p)
        except Exception:
            p = p.buffer(0)
            if p.is_empty: continue
            t = shapely.constrained_delaunay_triangles(p)
        for g in getattr(t, 'geoms', [t]):
            if g.is_empty: continue
            c = list(g.exterior.coords)[:3]
            out.append(c)
    return out

def flat(mesh, poly, y, col, kind, up=1):
    for a, b, c in tris_of(poly):
        mesh.tri((a[0], y, a[1]), (b[0], y, b[1]), (c[0], y, c[1]), col, kind, (a[0], a[1]), (b[0], b[1]), (c[0], c[1]), up=(0, up, 0))

def rings(poly):
    for p in polys(poly):
        p = orient(p, 1.0)
        yield list(p.exterior.coords), p
        for r in p.interiors: yield list(r.coords), p

def walls(mesh, poly, y0, ytop, col, kind):
    """vertical walls round a polygon (holes too); ytop is a number or a function of (x, z)"""
    f = ytop if callable(ytop) else (lambda x, z: ytop)
    for ring, p in rings(poly):
        u = 0.0
        for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
            L = math.hypot(x1 - x0, z1 - z0)
            if L < 0.01: continue
            # outward: the right-hand side of a counter-clockwise ring (x, z as a map); holes run clockwise, so it holds too
            out = ((z1 - z0) / L, 0, -(x1 - x0) / L)
            t0, t1 = f(x0, z0), f(x1, z1)
            mesh.quad((x0, y0, z0), (x1, y0, z1), (x1, t1, z1), (x0, t0, z0), col, kind, [(u, y0), (u + L, y0), (u + L, t1), (u, t0)], out)
            u += L

# ---------------------------------------------------------------------------------------------- read everything
print('reading...')
MORE = ['detail_soho.json', 'detail_bank.json', 'detail_vaux.json', 'detail_kingsx.json']
DET = load('detail.json') + load('detail_city.json') + load('detail_tower.json') + sum((load(f) for f in MORE), [])
_seen = set(); DET = [e for e in DET if not ((e['type'], e['id']) in _seen or _seen.add((e['type'], e['id'])))]   # the areas overlap
RIV = load('river.json'); TALL = load('tall.json'); WIDE = load('wide.json'); BRG = load('bridges.json')
EXT = box(-3800, -4400, 3800, 3300)                                    # the modelled ground
def bbox_poly(S, W, N, E): return Polygon([loc(W, S), loc(E, S), loc(E, N), loc(W, N)]).buffer(-5)
DETAIL_W = bbox_poly(51.4915, -0.1400, 51.5095, -0.1085)                # round the tower (fetch.py)
DETAIL_C = bbox_poly(51.5080, -0.0950, 51.5195, -0.0730)                # the City round 22 Bishopsgate
DETAIL_T = bbox_poly(51.5010, -0.0840, 51.5082, -0.0690)                # Tower Bridge and the Tower of London
BOXES = {'detail_soho.json': (51.5090, -0.1420, 51.5140, -0.1250), 'detail_bank.json': (51.5000, -0.1090, 51.5160, -0.0835), 'detail_vaux.json': (51.4840, -0.1300, 51.4920, -0.1170),
         'detail_kingsx.json': (51.5275, -0.1310, 51.5360, -0.1185)}   # King's Cross and St Pancras
DETAIL = unary_union([DETAIL_W] + ([DETAIL_C] if load('detail_city.json') else []) + ([DETAIL_T] if load('detail_tower.json') else [])
                     + [bbox_poly(*BOXES[f]) for f in MORE if load(f)])

river = unary_union([g for e in RIV if (g := to_geom(e)) is not None]).intersection(EXT.buffer(-1))
river = unary_union([p for p in polys(river) if p.area > 400])
print('river area', round(river.area))
land = EXT.difference(river)

# ---------------------------------------------------------------------------------------------- King's Cross and St Pancras
# The open tracks into both stations (rails_kingsx.json, fetch_rails.py). At King's Cross the ground is left out under the
# station: city.js lays its floor at street level and the tracks 1.1 m below, sloping down into the tunnel under Goods Way.
# St Pancras' tracks lie on a deck above the street, built whole in city.js. STATIONS holds floors, beds and the deck.
RAILS, STATIONS, KX_HOLE, deck = [], None, Polygon(), Polygon()
_rw = load('rails_kingsx.json')
if _rw:
    KX_BOX = bbox_poly(*BOXES['detail_kingsx.json'])
    rl, pf = {0: [], 1: []}, {0: [], 1: []}
    def straight(g):         # King's Cross as measured, not as drawn (kxfix.py)
        return shapely.transform(shapely.segmentize(g, 8), lambda c: np.array([kxfix.fix(x, z) for x, z in c]))
    for e in _rw:
        t = e.get('tags', {}); lay = num(t.get('layer'), 0) or 0
        if e['type'] != 'way': continue
        if t.get('railway') == 'platform' and lay >= 0 and t.get('ref'):
            g = to_geom(e)
            if g is not None:
                k = 0 if g.centroid.x > -400 or g.centroid.x > -425 and g.centroid.y > -3660 else 1
                pf[k].append(g if k else straight(g).buffer(0))
        if t.get('railway') != 'rail' or lay < -1 or 'Thameslink' in t.get('name', ''): continue
        ln = LineString(way_coords(e)).intersection(KX_BOX)
        for q in getattr(ln, 'geoms', [ln]):
            if q.geom_type != 'LineString' or q.length < 1: continue
            st = 0 if 'East Coast' in t.get('name', '') else 1
            if not st: q = straight(q)
            RAILS.append({'st': st, 'tun': t.get('tunnel') == 'yes' or lay < 0, 'c': [[round(x, 2), round(z, 2)] for x, z in q.coords]})
            if not RAILS[-1]['tun']: rl[st].append(q)
    def outline(i): return next(g for e in DET if e['type'] == 'way' and e['id'] == i and (g := to_geom(e)) is not None)
    def bed_of(lines, plat):
        near = unary_union([l.buffer(1.68, cap_style='flat') for l in lines] + [Point(p).buffer(1.68) for l in lines for p in l.coords[1:-1]]).buffer(0.6, join_style='mitre').buffer(-0.6, join_style='mitre')   # no kerb between two tracks
        wide = unary_union([l.buffer(4.6, cap_style='flat', join_style='round') for l in lines]).buffer(1.5).buffer(-1.5)
        return unary_union([near, wide.difference(plat)])
    jp = lambda g: [[[[round(x, 2), round(z, 2)] for x, z in r_.coords][:-1] for r_ in [p.exterior, *p.interiors]] for p in polys(g) if p.area > 1]
    KXO, SPO = outline(260720558), outline(4256246)
    p0, p1 = unary_union(pf[0]), unary_union(pf[1])
    inside = lambda o, plat: unary_union([plat, o])          # within the building everything that is not a track is floor
    b0, b1 = bed_of(rl[0], inside(KXO, p0)), bed_of(rl[1], inside(SPO, p1))
    KX_HOLE = unary_union([KXO, p0, b0]).buffer(0.05).buffer(-0.05)
    deck = unary_union([SPO, p1, b1]).buffer(3).buffer(-3)
    STATIONS = {'kx': {'floor': jp(KX_HOLE.difference(b0).simplify(0.05)), 'bed': jp(b0.simplify(0.05)), 'outline': jp(KXO)},
                'sp': {'floor': jp(deck.difference(b1).simplify(0.05)), 'bed': jp(b1.simplify(0.05)), 'deck': jp(deck.simplify(0.05)), 'outline': jp(SPO)}}
    print('stations: tracks', len(rl[0]), len(rl[1]), 'platforms', len(pf[0]), len(pf[1]), 'hole m2', round(KX_HOLE.area), 'deck m2', round(deck.area), 'bed', round(b0.area), round(b1.area))

# ---------------------------------------------------------------------------------------------- the ground partition
HW = {'motorway': 16, 'trunk': 14, 'primary': 13, 'secondary': 11, 'tertiary': 9, 'unclassified': 7, 'residential': 7, 'living_street': 6,
      'service': 4.5, 'primary_link': 7, 'secondary_link': 7, 'tertiary_link': 6, 'trunk_link': 7, 'busway': 7, 'road': 6}
PW = {'pedestrian': 7, 'footway': 2.6, 'path': 2, 'cycleway': 2.6, 'steps': 2.6, 'bridleway': 2.5, 'track': 3}
roads, paving, greens, routes, trees_xy = [], [], [], [], []
for e in DET:
    t = e.get('tags', {})
    hw = t.get('highway')
    if e['type'] == 'way' and hw:
        if t.get('tunnel') in ('yes', 'building_passage') or t.get('indoor') == 'yes' or hw in ('corridor', 'proposed', 'construction', 'platform', 'elevator'): continue
        if num(t.get('layer'), 0) < 0 or t.get('location') == 'underground': continue
        if t.get('bridge') and t.get('bridge') != 'no': continue      # bridges are built separately
        c = way_coords(e)
        if len(c) < 2: continue
        if t.get('area') == 'yes' and c[0] == c[-1] and len(c) >= 4:
            paving.append(Polygon(c).buffer(0)); continue
        line = LineString(c)
        if hw in HW:
            lanes = num(t.get('lanes'))
            w = HW[hw] if not lanes else max(5, lanes * 3.3 + 1)
            if t.get('oneway') == 'yes' and not lanes: w *= 0.6
            roads.append(line.buffer(w / 2, cap_style='flat', join_style='round', quad_segs=3))
            roads.append(Point(c[0]).buffer(w / 2, quad_segs=3)); roads.append(Point(c[-1]).buffer(w / 2, quad_segs=3))
            if hw in ('primary', 'secondary', 'trunk', 'tertiary', 'primary_link') and line.length > 15:
                routes.append((t.get('name') or str(e['id']), t.get('oneway') == 'yes', round(w, 1), hw, line))
        elif hw in PW:
            paving.append(line.buffer(PW[hw] / 2, cap_style='round', quad_segs=2))
    if e['type'] in ('way', 'relation') and (t.get('leisure') in ('park', 'garden', 'pitch') or t.get('landuse') in ('grass', 'recreation_ground')):
        g = to_geom(e)
        if g is not None: greens.append(g)
    if e['type'] == 'way' and t.get('amenity') == 'parking' and not t.get('building'):
        g = to_geom(e)
        if g is not None: paving.append(g)
    if e['type'] == 'node' and t.get('natural') == 'tree':
        trees_xy.append(loc(e['lon'], e['lat']))
for e in WIDE:
    g = to_geom(e)
    if g is None: continue
    t = e.get('tags', {})
    if t.get('natural') == 'water': greens.append(('lake', g))
    else: greens.append(g)
# routes for the traffic: the pieces of one street joined up
merged = {}
for name, one, w, hw, line in routes: merged.setdefault((name, one, hw), []).append((w, line))
routes = []
INNER = DETAIL.buffer(-3)   # Overpass hands over whole streets: keep the traffic where the roads are drawn
for (name, one, hw), items in merged.items():
    u = unary_union([l for _, l in items]).intersection(INNER)
    if u.is_empty or u.geom_type not in ('LineString', 'MultiLineString'):
        u = unary_union([g for g in getattr(u, 'geoms', []) if g.geom_type in ('LineString', 'MultiLineString')])
        if u.is_empty: continue
    m = linemerge(u) if u.geom_type == 'MultiLineString' else u
    w = max(x for x, _ in items)
    for ln in getattr(m, 'geoms', [m]):
        if ln.length > 40: routes.append({'c': [[round(x, 1), round(z, 1)] for x, z in ln.coords], 'w': w, 'one': one, 'k': hw})
print('routes', len(routes), 'km', round(sum(LineString(r['c']).length for r in routes) / 1000, 1))
lakes = unary_union([g[1] for g in greens if isinstance(g, tuple)]).intersection(land)
greens = [g for g in greens if not isinstance(g, tuple)]
print('ground: union...')
ROAD = unary_union(roads).intersection(land).intersection(DETAIL)
lakes = lakes.difference(ROAD)                                          # a strict partition: nothing may lie twice at y = 0
PAVE = unary_union(paving).intersection(land).intersection(DETAIL).difference(ROAD).difference(lakes)
GRASS = unary_union(greens).intersection(land).difference(ROAD).difference(PAVE).difference(lakes)
GROUND = land.difference(ROAD).difference(PAVE).difference(GRASS).difference(lakes)
ground = Mesh()
for poly, kind, col in ((GROUND, 0, mx('s1', 'o0', 0.35)), (ROAD, 1, mx('crust', 's0', 0.5)), (PAVE, 2, mx('o1', 'text', 0.25)),
                        (GRASS, 3, mx('green', 's1', 0.6)), (lakes, 4, mx('base', 'blue', 0.2))):
    flat(ground, poly.difference(KX_HOLE), 0.0, col, kind)
# the outer ring out to the horizon (the river ends at the model's edge; fog hides it)
flat(ground, box(-20000, -20000, 20000, 20000).difference(EXT), 0.0, mx('s1', 'o0', 0.35), 0)
print('ground tris', ground.count() // 3)

# ---------------------------------------------------------------------------------------------- bridges over the river
bridges = []
def bridge_kind(name, t):
    n = (name or '').lower()
    if 'westminster' in n: return 'westminster'
    if n == 'tower bridge': return 'towerbridge'
    if 'lambeth' in n: return 'lambeth'
    if 'jubilee' in n: return 'jubilee'
    if 'waterloo bridge' in n: return 'waterloo'
    if t.get('railway'): return 'rail'
    return 'road'
groups = {}
for e in BRG + [d for d in DET if d['type'] == 'way' and d.get('tags', {}).get('bridge') and (d['tags'].get('highway') or d['tags'].get('railway'))]:
    if e['type'] != 'way': continue
    t = e.get('tags', {})
    if t.get('man_made') == 'bridge': continue
    c = way_coords(e)
    if len(c) < 2: continue
    line = LineString(c)
    if not line.intersects(river): continue
    k = bridge_kind(t.get('name') or t.get('bridge:name'), t)
    key = (t.get('name') or t.get('bridge:name') or k, t.get('railway') or t.get('highway'))
    groups.setdefault(key, []).append(line)
WEST_BRIDGE = None
crossings = []
for (name, kindtag), lines in groups.items():
    u = unary_union(lines)
    m = linemerge(u) if u.geom_type == 'MultiLineString' else u
    k = bridge_kind(name, {'railway': kindtag} if kindtag in ('rail', 'light_rail', 'subway') else {})
    for ln in getattr(m, 'geoms', [m]):
        wet = ln.intersection(river)
        if wet.length < 60: continue
        # one straight crossing from bank to bank
        pts = [ln.interpolate(ln.project(Point(q))) for q in (list(wet.coords)[0] if wet.geom_type == 'LineString' else list(wet.geoms)[0].coords[0],
                                                             list(wet.coords)[-1] if wet.geom_type == 'LineString' else list(wet.geoms)[-1].coords[-1])]
        crossings.append({'name': name, 'k': k, 'kt': kindtag, 'a': (pts[0].x, pts[0].y), 'b': (pts[1].x, pts[1].y), 'len': wet.length})
# merge the carriageway and footway lines of one bridge, keep one crossing per bridge (the footbridges stay two)
bridge_out = []
for cr in sorted(crossings, key=lambda c: -c['len']):
    ax, az = cr['a']; bx, bz = cr['b']
    if bx < ax or (abs(bx - ax) < 1 and bz < az): ax, az, bx, bz = bx, bz, ax, az
    mid = ((ax + bx) / 2, (az + bz) / 2)
    dup = [o for o in bridge_out if (o['k'] == cr['k'] or cr['k'] == 'road') and math.hypot(o['mid'][0] - mid[0], o['mid'][1] - mid[1]) < (12 if cr['k'] == 'jubilee' else 40)]
    if dup: continue
    bridge_out.append({'name': cr['name'], 'k': cr['k'], 'a': (ax, az), 'b': (bx, bz), 'mid': mid})
for b in bridge_out: print('bridge', b['name'], b['k'], [round(v) for v in b['a'] + b['b']])
BRIDGE_ZONE = unary_union([LineString([b['a'], b['b']]).buffer(16 if b['k'] != 'jubilee' else 4) for b in bridge_out])

# ---------------------------------------------------------------------------------------------- embankment walls, parapets, lamps
walls_m = Mesh()
granite = mx(mx('o2', 'text', 0.35), 'lav', 0.08)
edge_lines = []
for p in polys(river):
    for ring in [p.exterior] + list(p.interiors):
        edge_lines.append(LineString(ring.coords))
EDGE = unary_union(edge_lines).difference(EXT.exterior.buffer(3))
for ln in getattr(EDGE, 'geoms', [EDGE]):
    c = list(ln.coords)
    for (x0, z0), (x1, z1) in zip(c, c[1:]):
        L = math.hypot(x1 - x0, z1 - z0)
        if L < 0.01: continue
        mxp, mzp = (x0 + x1) / 2, (z0 + z1) / 2
        nx, nz = (z1 - z0) / L, -(x1 - x0) / L
        if river.contains(Point(mxp - nx * 0.5, mzp - nz * 0.5)): nx, nz = -nx, -nz    # n points out over the water
        walls_m.quad((x0, WATER_Y - 4, z0), (x1, WATER_Y - 4, z1), (x1, 0.0, z1), (x0, 0.0, z0), granite, 5, None, (nx, 0, nz))
parapet_line = EDGE.difference(BRIDGE_ZONE)
lamps = []
for ln in getattr(parapet_line, 'geoms', [parapet_line]):
    c = list(ln.coords)
    for (x0, z0), (x1, z1) in zip(c, c[1:]):
        L = math.hypot(x1 - x0, z1 - z0)
        if L < 0.05: continue
        mxp, mzp = (x0 + x1) / 2, (z0 + z1) / 2
        nx, nz = (z1 - z0) / L, -(x1 - x0) / L
        if river.contains(Point(mxp - nx * 0.5, mzp - nz * 0.5)): nx, nz = -nx, -nz
        # the parapet stands 10 cm back from the wall face (flush faces fight), 0.7 m thick, 1.1 m high
        o0, o1 = 0.1, 0.8
        A = (x0 - nx * o0, z0 - nz * o0); B = (x1 - nx * o0, z1 - nz * o0); Ai = (x0 - nx * o1, z0 - nz * o1); Bi = (x1 - nx * o1, z1 - nz * o1)
        walls_m.quad((A[0], 0, A[1]), (B[0], 0, B[1]), (B[0], 1.1, B[1]), (A[0], 1.1, A[1]), granite, 6, [(0, 0), (L, 0), (L, 1.1), (0, 1.1)], (nx, 0, nz))
        walls_m.quad((Ai[0], 0, Ai[1]), (Bi[0], 0, Bi[1]), (Bi[0], 1.1, Bi[1]), (Ai[0], 1.1, Ai[1]), granite, 6, [(0, 0), (L, 0), (L, 1.1), (0, 1.1)], (-nx, 0, -nz))
        walls_m.quad((A[0], 1.1, A[1]), (B[0], 1.1, B[1]), (Bi[0], 1.1, Bi[1]), (Ai[0], 1.1, Ai[1]), granite, 6, None, (0, 1, 0))
    # lamps every 14 m along the wall within 1.8 km of the tower
    d = 7.0
    while d < ln.length:
        q = ln.interpolate(d); q2 = ln.interpolate(min(ln.length, d + 1))
        if math.hypot(q.x, q.y) < 1800:
            tx, tz = q2.x - q.x, q2.y - q.y; L = math.hypot(tx, tz) or 1
            nx, nz = tz / L, -tx / L
            if river.contains(Point(q.x - nx * 0.5, q.y - nz * 0.5)): nx, nz = -nx, -nz
            lamps.append([round(q.x - nx * 0.45, 2), round(q.y - nz * 0.45, 2)])
        d += 14
print('walls tris', walls_m.count() // 3, 'lamps', len(lamps))

# ---------------------------------------------------------------------------------------------- buildings
tower_fp = None; eye = None; hall = None
for e in DET:
    if e['type'] == 'way' and e['id'] == 123557148: tower_fp = to_geom(e)
    if e['type'] == 'way' and e['id'] == 204068874: eye = to_geom(e)
EXCLUDE = tower_fp.buffer(0.8)
PALACE_ZONE = Polygon([loc(-0.12514, 51.50069), loc(-0.12395, 51.50069), loc(-0.12425, 51.49800), loc(-0.12563, 51.49800)])   # rough box
# turn the box into the frame and widen it a little: from New Palace Yard to the end of Victoria Tower
PALACE_ZONE = box(-95, -14, 52, 300)
VT = None; CT = None
# the palace's own outline (relation 1567699): every part inside it gets the Gothic dress, not only those in the box
PAL_OUT = next((to_geom(e) for e in DET if e['type'] == 'relation' and e['id'] == 1567699), None)
# built by hand in city.js (frame metres): the river front with its 35 bays, the two oriel towers of the centre, the
# Speaker's and the Lord Chancellor's pavilions, the north and south returns, and Westminster Hall (way 367642704)
HAND_PAL = unary_union([box(43.0, 42.0, 56.5, 248.6), box(43.0, 11.8, 66.6, 42.6), box(43.0, 247.9, 66.2, 278.6),
                        box(0.2, 12.6, 54.4, 22.4), box(11.0, 268.6, 54.4, 277.9), box(43.4, 105.6, 56.2, 114.9), box(43.4, 176.1, 56.2, 185.4)]
                       + [to_geom(e).buffer(0.3) for e in DET if e['type'] == 'way' and e['id'] in (367642704, 367642699, 367642700)])
for e in DET:
    if e['type'] == 'way' and e['id'] == 367642689: VT = to_geom(e)
    if e['type'] == 'way' and e['id'] == 123557145: CT = to_geom(e)
def mrr(p):
    """oriented rectangle: centre, half-length, half-width, the long axis' unit vector"""
    r = p.minimum_rotated_rectangle; c = list(r.exterior.coords)[:4]
    e1 = np.subtract(c[1], c[0]); e2 = np.subtract(c[2], c[1])
    if np.linalg.norm(e1) < np.linalg.norm(e2): e1, e2 = e2, e1
    L, W = np.linalg.norm(e1), np.linalg.norm(e2)
    return np.mean(c, axis=0), L / 2, W / 2, e1 / max(L, 1e-9)
VT_INFO = None
if VT is not None:
    cen, hl, hw_, ax = mrr(VT); VT_INFO = {'x': round(cen[0], 2), 'z': round(cen[1], 2), 'w': round(2 * hw_, 2), 'l': round(2 * hl, 2), 'ang': round(math.atan2(ax[1], ax[0]), 4)}
CT_INFO = None
if CT is not None:
    cen = CT.centroid; CT_INFO = {'x': round(cen.x, 2), 'z': round(cen.y, 2), 'r': round(math.sqrt(CT.area / math.pi), 2)}

def collect(elems, outside_detail=False):
    items = []
    for e in elems:
        t = e.get('tags', {})
        isb, isp = 'building' in t and t.get('building') != 'no', 'building:part' in t and t.get('building:part') != 'no'
        if not (isb or isp) or e['type'] not in ('way', 'relation'): continue
        if t.get('location') == 'underground' or t.get('building') in ('roof',) and not t.get('height'): pass
        g = to_geom(e)
        if g is None or g.is_empty or g.area < 4: continue
        rp = g.representative_point()
        if outside_detail and DETAIL.contains(rp): continue
        if not EXT.contains(rp): continue
        items.append({'id': e['id'], 't': t, 'g': g, 'part': isp, 'rp': rp})
    return items
B = collect(DET) + collect(TALL, outside_detail=True)
seen = set(); B = [b for b in B if not (b['id'] in seen or seen.add(b['id']))]
# built by hand in city.js: Westminster Abbey with its Chapter House, and the Leadenhall Building (the Cheesegrater)
HAND = {364313092: 'Westminster Abbey', 363961396: 'Chapter House', 309413981: 'The Leadenhall Building',
        # the White Tower's oak stair (2016) and the Wardrobe Tower's stump, built with the keep
        369135775: 'White Tower stair', 369136189: 'Wardrobe Tower',
        # 22 Bishopsgate (its six mapped parts go to city.js), Fallow's house (2 St James's Market), Kawan's (12 Macclesfield
        # Street) and its neighbour No. 13
        # King's Cross, and St Pancras with the Midland Grand Hotel: built in city.js with their halls inside
        260720558: "King's Cross", 4256246: 'St Pancras', 15694166: 'Midland Grand Hotel',
        **{1423007800 + i: 'St Pancras roof %d' % i for i in range(7)},       # its roof over the platforms' north ends
        429266904: "King's Cross south-west canopy", 971709486: "King's Cross east lodge",
        46821177: 'Great Northern Hotel', 234296717: "King's Cross Square shops", 107005662: "King's Cross Square kiosk", 303377742: "King's Cross tube entrance",
        416442547: "King's Cross Square stair", 96299681: "King's Cross rotunda", 971709482: "King's Cross rotunda roof",
        717332347: '22 Bishopsgate Tower', 273759180: '2 St James\'s Market', 993439406: '12 Macclesfield Street', 993439410: '13 Macclesfield Street'}
# and the landmarks of the City and the South Bank, found by a point inside each (lat, lon)
HAND_LL = {"St Paul's Cathedral": (51.51385, -0.09835), 'The Shard': (51.50450, -0.08650), '30 St Mary Axe': (51.51448, -0.08033),
           '20 Fenchurch Street': (51.51130, -0.08350), 'White Tower': (51.50812, -0.07595), 'Tate Modern': (51.50775, -0.09935),
           'Switch House': (51.50705, -0.09945), "Shakespeare's Globe": (51.50810, -0.09715),
           # the SIS Building: built in city.js from its 27 mapped parts (their outlines, levels and colours), with
           # Farrell's details added by hand: the towers' grooves and steps, the fan-crowned drum, pylons, parapets
           'SIS Building': (51.48720, -0.12420),
           # the Abbey's Great Cloister and the Deanery range beside it (plain blocks with office windows in the map)
           'Great Cloisters': (51.499088, -0.128101), 'Deanery': (51.499168, -0.128298),
           "St Margaret's Church": (51.49987, -0.126699),
           # Trafalgar Square: the National Gallery's main block and St Martin-in-the-Fields
           'National Gallery': (51.508978, -0.128355), 'St Martin-in-the-Fields': (51.508824, -0.126623)}
# landmarks the map models well enough by itself: drawn from their mapped parts, only their outline goes to the HUD.
# The SIS Building is mapped as 27 parts (cream concrete, green glass, its two glazed skillion roofs), terraced down
# towards the river; a hand-made box on its bounding rectangle reached out over Albert Embankment.
MAPPED_LL = {}
MAPPED = {}
for name, (la, lo) in MAPPED_LL.items():
    p = Point(loc(lo, la)); hit = [b for b in B if not b['part'] and b['g'].buffer(2).contains(p)]
    if hit: MAPPED[max(hit, key=lambda b: b['g'].area)['id']] = name
    else: print('not found:', name)
for name, (la, lo) in HAND_LL.items():
    p = Point(loc(lo, la)); hit = [b for b in B if not b['part'] and b['g'].buffer(2).contains(p)]
    if hit: HAND[max(hit, key=lambda b: b['g'].area)['id']] = name
    else: print('not found:', name)
MAPPED_ZONE = unary_union([b['g'].buffer(1) for b in B if b['id'] in MAPPED])
# Trafalgar Square built by hand too: the column, the fountains, plinths and terrace, the gallery's portico and front
# (the square's frame: u along it, v toward the gallery, from the column; true east/south of the tower, then turned)
def _sq(U, V):
    x, z = -232.5 + U * 0.9661 - V * 0.2581, -780.0 - U * 0.2581 - V * 0.9661
    return (x * C + z * S, -x * S + z * C)
ZONES = [Polygon([_sq(-53, -14), _sq(53, -14), _sq(73, 112), _sq(-73, 112)])]
HAND_ZONE = unary_union([b['g'].buffer(1) for b in B if b['id'] in HAND] + ZONES)
# the Abbey's precinct south of the nave (the cloisters' ranges, the Little Cloister, Ashburnham House, the School, Dean's Yard's
# east side): old stone and brick ranges under pitched lead and slate roofs, drawn like the Palace, never as office blocks
# the Tower of London: its curtain walls, mural towers, gates and ruins are drawn as ragstone (no office windows), the
# Waterloo Block with its Gothic windows; their outlines go to city.js, which sets merlons on every wall top
CASTLE_BOX = Polygon([loc(-0.07895, 51.50672), loc(-0.07418, 51.50672), loc(-0.07418, 51.50936), loc(-0.07895, 51.50936)])
CASTLE_FP = unary_union([b['g'].buffer(0.5) for b in B if not b['part'] and CASTLE_BOX.contains(b['rp']) and
                         (b['t'].get('building') in ('castle', 'ruins', 'barracks') or re.search(r'(Tower|Mount|Bastion)$', b['t'].get('name', '')))])
RAG = mx(mx('o2', 'text', 0.5), 'yellow', 0.06)   # Kentish ragstone, grey-buff
CASTLE_TOPS = []
PRECINCT = Polygon([loc(-0.12955, 51.49938), loc(-0.12655, 51.49938), loc(-0.12655, 51.49845), loc(-0.12955, 51.49845)])
# restaurants shown in the HUD: their building's outline and height (the building stays in the map)
VENUE_LL = {'Fallow': (51.50915, -0.13320), 'Kawan': (51.51202, -0.13118)}
parts = [b for b in B if b['part']]
tree = shapely.STRtree([b['rp'] for b in parts])
print('buildings + parts', len(B), 'parts', len(parts))

def heights(t, g):
    h = num(t.get('height')) or num(t.get('building:height'))
    lv = num(t.get('building:levels'))
    rh = num(t.get('roof:height'))
    rl = num(t.get('roof:levels'))
    mh = num(t.get('min_height')) or ((num(t.get('building:min_level')) or 0) * 3.4)
    shape = (t.get('roof:shape') or 'flat').lower()
    if h is None:
        if lv is not None: h = mh + lv * 3.4 + (rh or (rl or 0) * 3.0)
        else:
            k = t.get('building', 'yes')
            base = {'house': 9, 'residential': 18, 'apartments': 20, 'office': 24, 'commercial': 18, 'retail': 8, 'church': 18, 'garage': 3,
                    'shed': 3, 'kiosk': 3, 'roof': 6, 'train_station': 16, 'hut': 3, 'toilets': 3, 'service': 4, 'transportation': 6}.get(k, 16)
            h = mh + base * (0.85 + 0.35 * ((hash(e_id_seed(t, g)) % 1000) / 1000))
    if rh is None: rh = 0 if shape == 'flat' else min(max(2.5, (h - mh) * 0.25), 8)
    rh = min(rh, max(0, h - mh - 0.5)) if shape != 'flat' else 0
    return mh, h - rh, h, shape
def e_id_seed(t, g): return (round(g.centroid.x), round(g.centroid.y))

def roof(mesh, g, yw, yt, shape, t, rcol, rkind, wcol, wkind, y0):
    """walls from y0 and the roof over polygon g; returns nothing"""
    rh = yt - yw
    if shape in ('flat', '') or rh < 0.3:
        walls(mesh, g, y0, yw, wcol, wkind); flat(mesh, g, yw, rcol, rkind); return
    if shape in ('pyramidal', 'cone'):
        walls(mesh, g, y0, yw, wcol, wkind)
        for p in polys(g):
            c = p.centroid; ring = list(orient(p, 1.0).exterior.coords)
            for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
                out = ((x0 + x1) / 2 - c.x, 0.5, (z0 + z1) / 2 - c.y)
                mesh.tri((x0, yw, z0), (x1, yw, z1), (c.x, yt, c.y), rcol, rkind, up=out)
        return
    if shape in ('dome', 'round', 'onion'):
        walls(mesh, g, y0, yw, wcol, wkind)
        for p in polys(g):
            c = p.centroid; ring = list(orient(p, 1.0).exterior.coords); N = 6
            prof = [(math.cos(a), math.sin(a)) for a in np.linspace(0, math.pi / 2, N + 1)]
            if shape == 'onion': prof = [(1.0, 0), (1.18, 0.25), (1.05, 0.5), (0.6, 0.78), (0.2, 0.93), (0.0, 1.0)]
            for (s0, h0), (s1, h1) in zip(prof, prof[1:]):
                for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
                    P = lambda x, z, s_, h_: (c.x + (x - c.x) * s_, yw + rh * h_, c.y + (z - c.y) * s_)
                    out = ((x0 + x1) / 2 - c.x, 0.6, (z0 + z1) / 2 - c.y)
                    mesh.quad(P(x0, z0, s0, h0), P(x1, z1, s0, h0), P(x1, z1, s1, h1), P(x0, z0, s1, h1), rcol, rkind, None, out)
        return
    if shape == 'skillion':
        d = num(t.get('roof:direction'))
        if d is None: d = 0
        dx, dz = bearing_vec(d)
        pr = [x * dx + z * dz for p in polys(g) for x, z in p.exterior.coords]
        lo, hi = min(pr), max(pr)
        f = lambda x, z: yt - rh * ((x * dx + z * dz) - lo) / max(hi - lo, 0.1)
        walls(mesh, g, y0, f, wcol, wkind)
        for a, b, c in tris_of(g):
            mesh.tri((a[0], f(*a), a[1]), (b[0], f(*b), b[1]), (c[0], f(*c), c[1]), rcol, rkind, up=(0, 1, 0))
        return
    cen, hl, hw_, ax = mrr(g)
    if shape in ('gabled', 'saltbox', 'gambrel') or (shape in ('hipped', 'half-hipped', 'mansard') and False):
        across = (t.get('roof:orientation') == 'across')
        u = ax if not across else np.array([-ax[1], ax[0]])
        v = np.array([-u[1], u[0]]); half = hw_ if not across else hl
        if half < 0.5: walls(mesh, g, y0, yw, wcol, wkind); flat(mesh, g, yw, rcol, rkind); return
        f = lambda x, z: yw + rh * max(0.0, 1 - abs((x - cen[0]) * v[0] + (z - cen[1]) * v[1]) / half)
        ridge = LineString([tuple(cen - u * 5000), tuple(cen + u * 5000)])
        try: pieces = polys(unary_union(list(split(g, ridge).geoms)))
        except Exception: pieces = polys(g)
        # walls: the outline with the ridge crossings inserted
        gg = g
        try: gg = shapely.segmentize(g, 2000); gg = unary_union(pieces)
        except Exception: pass
        walls(mesh, gg, y0, f, wcol, wkind)
        for pc in pieces:
            for a, b, c in tris_of(pc):
                mesh.tri((a[0], f(*a), a[1]), (b[0], f(*b), b[1]), (c[0], f(*c), c[1]), rcol, rkind, up=(0, 1, 0))
        return
    # hipped, mansard and anything else: a band from the eaves up to an inset outline
    walls(mesh, g, y0, yw, wcol, wkind)
    frac = {'mansard': 0.45, 'half-hipped': 0.9}.get(shape, 0.97)
    inner = g.buffer(-hw_ * frac, join_style='mitre')
    if inner.is_empty or inner.area < 0.05:
        inner = g.buffer(-hw_ * 0.6, join_style='mitre')
    if inner.is_empty:
        roof(mesh, g, yw, yt, 'pyramidal', t, rcol, rkind, wcol, wkind, yw); return
    band = g.difference(inner)
    ib = inner.boundary
    def fh(x, z): return yt if ib.distance(Point(x, z)) < 0.05 else yw
    for a, b, c in tris_of(band):
        mesh.tri((a[0], fh(*a), a[1]), (b[0], fh(*b), b[1]), (c[0], fh(*c), c[1]), rcol, rkind, up=(0, 1, 0))
    flat(mesh, inner, yt, rcol, rkind)

city, palace = Mesh(), Mesh()
palace_parts = []
items = []
n_skip = 0; n_drawn = 0
for b in B:
    t, g = b['t'], b['g']
    if EXCLUDE.contains(b['rp']) or (eye is not None and eye.buffer(3).contains(b['rp'])): n_skip += 1; continue
    if river.buffer(-2).contains(b['rp']): n_skip += 1; continue          # boats and barges moored in the river
    if BRIDGE_ZONE.contains(b['rp']): n_skip += 1; continue
    if b['id'] in HAND or HAND_ZONE.contains(b['rp']): continue   # their mapped parts too
    if not b['part']:
        # an outline whose parts are mapped is drawn by its parts only
        idx = tree.query(g)
        inside = [parts[i] for i in idx if g.buffer(0.5).contains(parts[i]['rp'])]
        if inside and sum(p['g'].area for p in inside) > 0.25 * g.area: continue
    mh, yw, yt, shape = heights(t, g)
    # the SIS Building's office floors are tall (≈ 4 m: 12 levels to a main roof of about 48 m, the top near 58 m)
    if MAPPED_ZONE.contains(b['rp']) and t.get('building:levels'): mh, yw, yt = mh * 1.25, yw * 1.25, yt * 1.25
    if not b['part']: n_drawn += 1
    in_precinct = PRECINCT.contains(b['rp']) and yt < 30
    if in_precinct and shape == 'flat':
        t = dict(t); t['roof:shape'] = 'hipped'; mh, yw, yt, shape = heights(t, g)
    in_castle = CASTLE_FP.contains(b['rp'])
    in_palace = in_castle or in_precinct or (PALACE_ZONE.contains(b['rp']) or (PAL_OUT is not None and PAL_OUT.buffer(1).contains(b['rp']))) and 'Jewel' not in t.get('name', '')
    # Victoria Tower and the Central Tower's upper stages are built by hand in city.js
    if VT is not None and VT.buffer(1.5).contains(b['rp']): continue
    if CT is not None and CT.buffer(4).contains(b['rp']) and (mh >= 24 or b['id'] == 123557145) and b['id'] != 123557145: continue
    wc = tagcol(t.get('building:colour') or t.get('colour'))
    rc = tagcol(t.get('roof:colour'))
    if in_palace and not in_castle and not in_precinct:
        g = unary_union([p for p in polys(g.difference(HAND_PAL)) if p.area > 1.5])
        if g.is_empty: continue
    if in_palace:
        if t.get('building:part') == 'yes' and t.get('roof:colour') == '#ddbb55': rc = mx('yellow', 'peach', 0.35)
        wcol = STONE; rcol = PAL_ROOF if rc is None or (rc.mean() < 200) else STONE
        wkind = 14 if t.get('window') == 'no' or g.area < 30 else 12
        if in_castle:
            wcol = RAG; wkind = 12 if 'Waterloo' in t.get('name', '') or t.get('building') == 'barracks' else 14
            if shape == 'flat' and yw > 2.5:
                for q in polys(g): CASTLE_TOPS.append([round(yw, 2)] + [[round(x, 2), round(z, 2)] for x, z in orient(q, 1.0).exterior.coords][:-1])
        roof(palace, g, mh, yw, yt, shape, t, rcol, 13 if rcol is PAL_ROOF else 14, wcol, wkind, mh) if False else roof(palace, g, yw, yt, shape, t, rcol, 13 if rcol is PAL_ROOF else 14, wcol, wkind, mh)
        if mh > 0.5: flat(palace, g, mh, wcol, wkind, up=-1)
        if not in_precinct and not in_castle: palace_parts.append({'g': g, 'yw': yw, 'mh': mh, 'shape': shape, 'area': g.area})   # the Palace's buttresses, not the precinct's
        continue
    items.append({'b': b, 'g': g, 'mh': mh, 'yw': yw, 'yt': yt, 'shape': shape, 'wc': wc, 'rc': rc})
# Two volumes in the same place at the same height z-fight (flickering windows): OSM often has a building twice, as two
# overlapping outlines, or parts that overlap. Where their walls stand at the same height, the taller keeps the shared
# ground and the lower one is cut back to the rest; a part set on top of another (a spire on its tower) is left alone.
items.sort(key=lambda it: -it['yt'])
itree = shapely.STRtree([it['g'] for it in items])
n_cut = 0
for k, it in enumerate(items):
    for j in itree.query(it['g']):
        if j >= k: continue
        o = items[j]
        if o['g'].is_empty or min(o['yw'], it['yw']) - max(o['mh'], it['mh']) < 1.0: continue
        try: inter = it['g'].intersection(o['g']).area
        except Exception: continue
        if inter > 0.5:
            it['g'] = it['g'].difference(o['g'].buffer(0.02)); n_cut += 1
            if it['g'].is_empty: break
    if not it['g'].is_empty: it['g'] = unary_union([p for p in polys(it['g']) if p.area > 0.5])
print('overlaps cut', n_cut)
# what city.js builds by hand keeps its ground: slivers of neighbours reaching in are cut away
HAND_FP = [b['g'] for b in B if b['id'] in HAND and not b['part']] + [g for g in (tower_fp, eye) if g is not None]
for it in items:
    for zg in HAND_FP:
        if not it['g'].is_empty and it['g'].intersection(zg).area > 0.5: it['g'] = unary_union([p for p in polys(it['g'].difference(zg.buffer(0.3))) if p.area > 0.5])
# the check: no building from the map may still stand inside what city.js builds by hand
AUDIT = [('palace', PAL_OUT), ('station tracks', KX_HOLE), ('station deck', deck)] + [(HAND[b['id']], b['g']) for b in B if b['id'] in HAND and not b['part']] + [('tower', tower_fp), ('eye', eye)]
for name, zg in AUDIT:
    if zg is None: continue
    for it in items:
        if it['g'].is_empty: continue
        a = it['g'].intersection(zg).area
        if a > 2: print('AUDIT', name, it['b']['id'], it['b']['t'].get('name', ''), round(a), 'm2', 'h', round(it['yt']))
for it in items:
    b, g, mh, yw, yt, shape, wc, rc = it['b'], it['g'], it['mh'], it['yw'], it['yt'], it['shape'], it['wc'], it['rc']
    if g.is_empty: continue
    t = b['t']
    h = yt
    if wc is not None and MAPPED_ZONE.contains(b['rp']) and (t.get('building:colour') or '').lower() == '#c8b49c': wcol = mx(mx('text', 'yellow', 0.4), 'peach', 0.12)   # the SIS Building's cream concrete
    elif wc is not None: wcol = mochafy(wc)
    else:
        r = rnd.random()
        wcol = mx(mx('s1', 'o0', r * 0.6), 'peach', rnd.random() * 0.1) if h < 60 else mx(mx('o0', 'sky', 0.15), 'o1', r * 0.5)
    rcol = mochafy(rc) if rc is not None else mx(wcol, 'crust', 0.35)
    tall_glass = h >= 60 and wc is None
    glassy = t.get('building:material') == 'glass' or (t.get('building:colour') or '').lower() == '#01484a'   # the SIS Building's green glazing
    roof(city, g, yw, yt, shape, t, rcol, 11, wcol, 15 if (tall_glass or glassy) else (17 if t.get('window') == 'no' else 10), mh)
    if mh > 0.5: flat(city, g, mh, wcol, 17, up=-1)
print('city tris', city.count() // 3, 'palace tris', palace.count() // 3, 'skipped', n_skip)

# ---------------------------------------------------------------------------------------------- the palace's Gothic dress
# buttresses on every outer face, a parapet above the eaves and a pinnacle on each buttress
P_UNION = unary_union([p['g'] for p in palace_parts])
ptree = shapely.STRtree([p['g'] for p in palace_parts])
pin_col, n_pin = STONE * 0.97, 0
for pp in palace_parts:
    if pp['yw'] - pp['mh'] < 9 or pp['area'] < 40: continue
    yw = pp['yw']
    for ring, poly in rings(pp['g']):
        for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
            L = math.hypot(x1 - x0, z1 - z0)
            if L < 5: continue
            ux, uz = (x1 - x0) / L, (z1 - z0) / L; nx, nz = uz, -ux
            mxp, mzp = (x0 + x1) / 2 + nx * 1.2, (z0 + z1) / 2 + nz * 1.2
            # an outer face: nothing of the palace as tall stands just in front of it
            q = Point(mxp, mzp)
            if HAND_PAL.distance(Point((x0 + x1) / 2, (z0 + z1) / 2)) < 1.0: continue   # the cut against the hand-built front
            if any(palace_parts[i]['g'].contains(q) and palace_parts[i]['yw'] > yw - 3 for i in ptree.query(q)): continue
            ry = math.atan2(-uz, ux)
            # parapet: the face carried 1.4 m above the eaves, and its inner face
            for (o, yb, yh, k) in ((0.0, yw, 1.4, 1), (0.45, yw, 1.4, -1)):
                a = (x0 - nx * o, z0 - nz * o); b2 = (x1 - nx * o, z1 - nz * o)
                palace.quad((a[0], yb, a[1]), (b2[0], yb, b2[1]), (b2[0], yb + yh, b2[1]), (a[0], yb + yh, a[1]), STONE, 14, [(0, yb), (L, yb), (L, yb + yh), (0, yb + yh)], (nx * k, 0, nz * k))
            a = (x0, z0); b2 = (x1, z1); ai = (x0 - nx * 0.45, z0 - nz * 0.45); bi = (x1 - nx * 0.45, z1 - nz * 0.45)
            palace.quad((a[0], yw + 1.4, a[1]), (b2[0], yw + 1.4, b2[1]), (bi[0], yw + 1.4, bi[1]), (ai[0], yw + 1.4, ai[1]), STONE, 14, None, (0, 1, 0))
            # buttresses and pinnacles, one per bay of about 4.6 m
            nb = max(1, round(L / 4.6))
            for i in range(nb + 1):
                s = i / nb
                bx, bz = x0 + (x1 - x0) * s + nx * 0.35, z0 + (z1 - z0) * s + nz * 0.35
                corner = i in (0, nb)
                w = 1.3 if corner else 0.75
                palace.box(bx, pp['mh'], bz, w, yw + 1.4 - pp['mh'], 0.7 if not corner else 1.3, STONE, 14, ry)
                if not corner and i % 2: continue      # a pinnacle on every other buttress, a bigger one at each corner
                hgt = 3.0 if corner else 1.4
                palace.box(bx, yw + 1.4, bz, w * 0.8, hgt, w * 0.8 if not corner else 1.0, STONE, 14, ry)
                palace.pyramid(bx, yw + 1.4 + hgt, bz, w * 0.85, hgt * (1.0 if corner else 1.2), STONE, 14, -ry)
                n_pin += 1
print('pinnacles', n_pin, 'palace tris', palace.count() // 3)

# ---------------------------------------------------------------------------------------------- piers (floating pontoons)
piers = Mesh()
for e in DET:
    t = e.get('tags', {})
    if t.get('man_made') != 'pier': continue
    g = to_geom(e)
    if g is None:
        c = way_coords(e)
        if len(c) < 2: continue
        g = LineString(c).buffer(2.5, cap_style='flat')
    g = g.intersection(river)
    if g.is_empty or g.area < 20: continue
    walls(piers, g, WATER_Y - 0.4, WATER_Y + 1.3, mx('o0', 'text', 0.3), 16); flat(piers, g, WATER_Y + 1.3, mx('o1', 'text', 0.3), 16)
print('pier tris', piers.count() // 3)

# ---------------------------------------------------------------------------------------------- trees
TREES = []
bld_union = unary_union([b['g'] for b in B if DETAIL.contains(b['rp'])])
tt = shapely.STRtree([Point(p) for p in trees_xy]) if trees_xy else None
for x, z in trees_xy:
    if land.contains(Point(x, z)) and not KX_HOLE.contains(Point(x, z)): TREES.append([round(x, 1), round(z, 1), round(0.8 + rnd.random() * 0.6, 2)])
# parks without mapped trees get scattered ones
for p in polys(GRASS):
    if p.area < 600: continue
    minx, minz, maxx, maxz = p.bounds
    dens = 1 / 260.0
    n = int(p.area * dens)
    for _ in range(n * 3):
        if n <= 0: break
        x, z = rnd.uniform(minx, maxx), rnd.uniform(minz, maxz)
        q = Point(x, z)
        if not p.contains(q) or KX_HOLE.contains(q): continue
        if math.hypot(x, z) > 3400: continue
        if tt is not None and any(Point(trees_xy[i]).distance(q) < 7 for i in tt.query(q.buffer(7))): n -= 1; continue
        TREES.append([round(x, 1), round(z, 1), round(0.7 + rnd.random() * 0.7, 2)]); n -= 1
print('trees', len(TREES))

# ---------------------------------------------------------------------------------------------- filler blocks beyond the mapped area
FILL = []
blocked = unary_union([river.buffer(25), GRASS, lakes, DETAIL.buffer(10)] + [b['g'].buffer(12) for b in B if not DETAIL.contains(b['rp'])])
prep = shapely.prepared.prep(blocked)
for i in range(60000):
    if len(FILL) >= 8600: break
    r = 900 + (rnd.random() ** 0.75) * 2900; a = rnd.random() * 2 * math.pi
    x, z = math.cos(a) * r, math.sin(a) * r
    if not EXT.buffer(-30).contains(Point(x, z)): continue
    w, d = 12 + rnd.random() * 26, 12 + rnd.random() * 26
    if prep.intersects(box(x - w / 2, z - d / 2, x + w / 2, z + d / 2)): continue
    h = 9 + rnd.random() * 16 + rnd.random() ** 3 * 22
    FILL.append([round(x, 1), round(z, 1), round(w, 1), round(d, 1), round(h, 1), round((rnd.random() - 0.5) * 0.4 if rnd.random() < 0.4 else 0, 3)])
print('filler', len(FILL))

# ---------------------------------------------------------------------------------------------- named towers
# the UNESCO World Heritage Site (Palace, Abbey, St Margaret's): its outline marks the Westminster section in the HUD
WHS = None
for e in load('whs.json'):
    g = to_geom(e)
    if g is not None and not g.is_empty:
        g = max(polys(g), key=lambda p: p.area).simplify(1.5)
        WHS = {'pts': [[round(x, 1), round(z, 1)] for x, z in g.exterior.coords][:-1], 'area': round(g.area)}
print('whs', WHS and (len(WHS['pts']), WHS['area']))
LANDMARKS = {}
for b in B:
    if b['id'] in HAND or b['id'] in MAPPED:
        cen, hl, hw_, ax = mrr(b['g'])
        LANDMARKS[HAND.get(b['id']) or MAPPED[b['id']]] = {'x': round(cen[0], 1), 'z': round(cen[1], 1), 'l': round(2 * hl, 1), 'w': round(2 * hw_, 1), 'ax': [round(ax[0], 4), round(ax[1], 4)],
            'h': num(b['t'].get('height')), 'pts': [[round(x, 2), round(z, 2)] for x, z in orient(b['g'].simplify(0.3), 1.0).exterior.coords][:-1]}
# the SIS Building's parts, for city.js
sis = next((b for b in B if HAND.get(b['id']) == 'SIS Building'), None)
if sis:
    zone, SP = sis['g'].buffer(1), []
    for b in B:
        if b['part'] and zone.contains(b['rp']):
            t, g = b['t'], max(polys(b['g']), key=lambda p: p.area)
            SP.append({'id': b['id'], 'lv': num(t.get('building:levels'), 1), 'green': (t.get('building:colour') or '').lower() == '#01484a',
                       'roof': t.get('roof:shape') or 'flat', 'dir': num(t.get('roof:direction')), 'rl': num(t.get('roof:levels')),
                       'pts': [[round(x, 2), round(z, 2)] for x, z in orient(g.simplify(0.2), 1.0).exterior.coords][:-1]})
    # what the parts leave of the outline: the glazed atria between the blocks, as high as the lowest block beside them
    PU = unary_union([b['g'] for b in B if b['part'] and zone.contains(b['rp'])])
    # (and the slots between blocks the outline leaves out: on the landward side two light wells ran down to the street)
    shut = PU.buffer(3.5, join_style='mitre').buffer(-3.5, join_style='mitre')
    rest = unary_union([sis['g'], shut]).difference(PU.buffer(0.05)).buffer(-0.3, join_style='mitre').buffer(0.3, join_style='mitre')
    for g in polys(rest):
        if g.area < 4: continue
        near = [q['lv'] for q, b in zip(SP, [b for b in B if b['part'] and zone.contains(b['rp'])]) if b['g'].distance(g) < 0.6]
        SP.append({'lv': min(near) if near else 1, 'green': False, 'roof': 'atrium', 'dir': None, 'rl': None,
                   'pts': [[round(x, 2), round(z, 2)] for x, z in orient(g.simplify(0.2), 1.0).exterior.coords][:-1]})
        print('sis atrium', round(g.area), 'm2, levels', SP[-1]['lv'])
    LANDMARKS['SIS Building']['parts'] = SP
    print('sis parts', len(SP))
for name, (la, lo) in VENUE_LL.items():
    p = Point(loc(lo, la)); hit = sorted([b for b in B if not b['part'] and b['g'].distance(p) < 12], key=lambda b: b['g'].distance(p))
    if not hit: print('venue not found:', name); continue
    b = next((h for h in hit if h['t'].get('name') == name), hit[0]); cen = b['g'].centroid
    # the outline is drawn round what the map shows there: OSM often has the venue and its house as two overlapping
    # ways (Kawan), so the height is the highest of them, as heights() builds it
    same = [o for o in B if not o['part'] and o['g'].intersection(b['g']).area > 0.5 * min(o['g'].area, b['g'].area)]
    LANDMARKS[name] = {'x': round(cen.x, 1), 'z': round(cen.y, 1), 'at': [round(p.x, 1), round(p.y, 1)], 'h': round(max(heights(o['t'], o['g'])[2] for o in same), 1),
                       'name': b['t'].get('name', ''), 'pts': [[round(x, 2), round(z, 2)] for x, z in orient(b['g'].simplify(0.3), 1.0).exterior.coords][:-1]}
for b in B:
    n = b['t'].get('name', '')
    if n in ('22 Bishopsgate Tower',) and not b['part']:
        cen, hl, hw_, ax = mrr(b['g'])
        LANDMARKS[n] = {'x': round(cen[0], 1), 'z': round(cen[1], 1), 'l': round(2 * hl, 1), 'w': round(2 * hw_, 1), 'ang': round(math.atan2(-ax[1], ax[0]), 4),
                        'h': num(b['t'].get('height')), 'levels': num(b['t'].get('building:levels')),
                        'pts': [[round(x, 2), round(z, 2)] for x, z in orient(b['g'].simplify(0.3), 1.0).exterior.coords][:-1]}
# 22 Bishopsgate steps back: the restaurants sit in its top part only, above the 260 m shoulder of the others
L22 = LANDMARKS.get('22 Bishopsgate Tower')
if L22:
    out = next(b['g'] for b in B if b['t'].get('name') == '22 Bishopsgate Tower' and not b['part'])
    p22 = [b for b in B if b['part'] and out.buffer(2).contains(b['g'].centroid)]
    top = [b['g'] for b in p22 if (num(b['t'].get('height')) or 0) >= L22['h'] - 2]
    if top:
        g = max(polys(unary_union(top)), key=lambda p: p.area)
        upper = [b['g'] for b in p22 if (num(b['t'].get('height')) or 0) >= 250]   # the floor plate at level 58 (Horizon 22)
        up = max(polys(unary_union([u.buffer(0.3) for u in upper]).buffer(-0.3)), key=lambda p: p.area)
        L22['outline'] = [[round(x, 2), round(z, 2)] for x, z in orient(up.simplify(0.3), 1.0).exterior.coords][:-1]
        print('22 Bishopsgate level-58 plate', round(up.area), 'm2')
        L22['pts'] = [[round(x, 2), round(z, 2)] for x, z in orient(g.simplify(0.3), 1.0).exterior.coords][:-1]
        L22['parts'] = [{'id': b['id'], 'h': num(b['t'].get('height')), 'mh': num(b['t'].get('min_height')) or 0,
                         'pts': [[round(x, 2), round(z, 2)] for x, z in orient(b['g'].simplify(0.2), 1.0).exterior.coords][:-1]} for b in p22]
        L22['shoulder'] = max([num(b['t'].get('height')) or 0 for b in p22 if (num(b['t'].get('height')) or 0) < L22['h'] - 2] or [0])
        print('22 Bishopsgate top part', len(L22['pts']), 'pts, shoulder', L22['shoulder'], 'area', round(g.area))
print('landmarks', {k: {kk: vv for kk, vv in v.items() if kk != 'pts'} for k, v in LANDMARKS.items()})

# ---------------------------------------------------------------------------------------------- write
def pack(m):
    p = np.asarray(m.p, np.float32).reshape(-1, 3)
    uv = np.clip(np.round(np.asarray(m.uv, np.float64).reshape(-1, 2) * 8), -32767, 32767).astype(np.int16)
    c = np.clip(np.asarray(m.c, np.float64).reshape(-1, 4), 0, 255).astype(np.uint8)
    return p, uv, c
os.makedirs(os.path.join(OUT, 'data'), exist_ok=True)
blob = bytearray(); layers = {}
riv = Mesh()
for a, b_, c in tris_of(river): riv.tri((a[0], 0, a[1]), (b_[0], 0, b_[1]), (c[0], 0, c[1]), (0, 0, 0), 0, up=(0, 1, 0))
for name, m in (('ground', ground), ('walls', walls_m), ('city', city), ('palace', palace), ('piers', piers), ('river', riv)):
    p, uv, c = pack(m)
    ent = {'n': int(len(p))}
    for key, arr in (('p', p), ('uv', uv), ('c', c)):
        while len(blob) % 4: blob.append(0)
        ent[key] = len(blob); blob += arr.tobytes()
    layers[name] = ent
    print(name, len(p), 'verts')
open(os.path.join(OUT, 'data', 'westminster.bin'), 'wb').write(bytes(blob))
# Westminster Bridge for city.js: the west end, the angle (as rotation.y) and the length from bank to bank
wb = next((b for b in bridge_out if b['k'] == 'westminster'), None)
def rb(b):
    (ax, az), (bx, bz) = b['a'], b['b']
    return {'name': b['name'], 'k': b['k'], 'x': round(ax, 2), 'z': round(az, 2), 'ang': round(math.atan2(-(bz - az), bx - ax), 5), 'len': round(math.hypot(bx - ax, bz - az), 2)}
ec = eye.centroid if eye is not None else Point(0, 0)
ecen, ehl, ehw, eax = mrr(eye) if eye is not None else ((0, 0), 0, 0, (1, 0))
meta = {
    'note': 'Westminster from OpenStreetMap, (c) OpenStreetMap contributors, ODbL. Built by tools/osm/westminster.py',
    'buildings': n_drawn, 'theta': round(math.degrees(THETA), 3), 'water': WATER_Y, 'layers': layers,
    'bridges': [rb(b) for b in bridge_out], 'westminsterBridge': rb(wb) if wb else None,
    'eye': {'x': round(ecen[0], 2), 'z': round(ecen[1], 2), 'ang': round(math.atan2(-eax[1], eax[0]), 5), 'len': round(2 * ehl, 1)},
    'castle': CASTLE_TOPS, 'victoriaTower': VT_INFO, 'centralTower': CT_INFO, 'landmarks': LANDMARKS, 'whs': WHS, 'detail': [[[round(x, 1), round(z, 1)] for x, z in p.exterior.coords][:-1] for p in polys(DETAIL)],
    'rails': RAILS, 'stations': STATIONS, 'lamps': lamps, 'trees': TREES, 'filler': FILL, 'routes': routes,
}
json.dump(meta, open(os.path.join(OUT, 'data', 'westminster.json'), 'w'), separators=(',', ':'))
print('bin MB', round(len(blob) / 1e6, 2), 'json MB', round(os.path.getsize(os.path.join(OUT, 'data', 'westminster.json')) / 1e6, 2))

# ---------------------------------------------------------------------------------------------- debug plan
try:
    from PIL import Image, ImageDraw
    S_, R_ = 2400, 1300
    im = Image.new('RGB', (S_, S_), (30, 30, 46)); dr = ImageDraw.Draw(im)
    T = lambda x, z: ((x + R_) / (2 * R_) * S_, (z + R_) / (2 * R_) * S_)
    def fill(g, col):
        for p in polys(g):
            dr.polygon([T(*q) for q in p.exterior.coords], fill=col)
            for r in p.interiors: dr.polygon([T(*q) for q in r.coords], fill=(30, 30, 46))
    clip = box(-R_, -R_, R_, R_)
    fill(GRASS.intersection(clip), (80, 110, 80)); fill(PAVE.intersection(clip), (120, 120, 140)); fill(ROAD.intersection(clip), (20, 20, 30))
    fill(river.intersection(clip), (60, 80, 150))
    for b in B:
        if clip.contains(b['rp']):
            for p in polys(b['g']): dr.polygon([T(*q) for q in p.exterior.coords], outline=(220, 200, 160) if PALACE_ZONE.contains(b['rp']) else (180, 180, 200))
    for bo in bridge_out: dr.line([T(*bo['a']), T(*bo['b'])], fill=(250, 120, 80), width=5)
    for x, z, s in TREES:
        if abs(x) < R_ and abs(z) < R_: X, Z = T(x, z); dr.ellipse([X - 2, Z - 2, X + 2, Z + 2], fill=(140, 200, 140))
    for f in FILL:
        if abs(f[0]) < R_ and abs(f[1]) < R_: X, Z = T(f[0], f[1]); dr.rectangle([X - 3, Z - 3, X + 3, Z + 3], outline=(150, 120, 120))
    dr.ellipse([T(-4, -4), T(4, 4)], fill=(255, 0, 0))
    im.save(os.path.join(CACHE, 'plan.png'))
except Exception as ex:
    print('plan failed', ex)
