"""Dresden for Mocha Dresden, from OpenStreetMap (data (c) OpenStreetMap contributors, ODbL).

Reads the Overpass extracts that fetch_dresden.py writes into a cache folder (detail_alt.json, detail_ost.json, detail_nord.json,
river.json, green.json) and writes data/dresden.bin + data/dresden.json into the wallpaper: the ground as one planar
partition (land, roads, pavements, grass: nothing overlaps, so nothing z-fights), the Elbe with sloping banks where the
Elbwiesen run down to the water and quay walls where a street meets it, every building and building part extruded with
its roof shape (Dresden's old town is mapped in 3D down to the cathedral's statues), trees, traffic and tram routes, the
bridges' lines, and filler blocks for the city beyond the mapped area.

The frame: origin at the Frauenkirche, x east, z south, y up, metres. Elbe water at WATER_Y at a middle level (Pegel
Dresden about 1.8 m); city.js moves it with the live gauge.

usage: python dresden.py <cache dir> <wallpaper dir>
"""
import json, math, sys, os, random
import numpy as np
import shapely
from shapely.geometry import Polygon, MultiPolygon, LineString, Point, box
from shapely.ops import polygonize, unary_union, linemerge
from shapely.geometry.polygon import orient

CACHE, OUT = sys.argv[1], sys.argv[2]
LAT0, LON0 = 51.05186, 13.74157               # the Frauenkirche
KX, KZ = math.cos(math.radians(LAT0)) * 111320, 110540
WATER_Y = -4.0                                # the Elbe at a middle level, 4 m below the streets
BANK_W = 10.0                                 # the width of a sloping bank
rnd = random.Random(7)

def loc(lon, lat): return ((lon - LON0) * KX, -(lat - LAT0) * KZ)
def bearing_vec(deg): return (math.sin(math.radians(deg)), -math.cos(math.radians(deg)))
def load(name):
    p = os.path.join(CACHE, name)
    return json.load(open(p, encoding='utf-8'))['elements'] if os.path.exists(p) else []
def way_coords(e): return [loc(p['lon'], p['lat']) for p in e.get('geometry', []) if p]
def to_geom(e):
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
        if inner: po = po.difference(unary_union(list(polygonize(linemerge(inner)))))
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
def ring_pts(g, tol=0.3): return [[round(x, 2), round(z, 2)] for x, z in orient(g.simplify(tol), 1.0).exterior.coords][:-1]

# ---------------------------------------------------------------------------------------------- colours (Mocha)
def hx(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)
PAL = {k: hx(v) for k, v in dict(crust='11111b', mantle='181825', base='1e1e2e', s0='313244', s1='45475a', s2='585b70', o0='6c7086',
       o1='7f849c', o2='9399b2', sub0='a6adc8', text='cdd6f4', lav='b4befe', blue='89b4fa', sky='89dceb', teal='94e2d5', green='a6e3a1',
       yellow='f9e2af', peach='fab387', maroon='eba0ac', red='f38ba8', mauve='cba6f7', rose='f5e0dc', flam='f2cdcd').items()}
def mx(a, b, t): return (a if isinstance(a, np.ndarray) else PAL[a]) * (1 - t) + (b if isinstance(b, np.ndarray) else PAL[b]) * t
NAMED = {'grey': '808080', 'gray': '808080', 'white': 'f0f0f0', 'black': '202020', 'red': 'b04030', 'brown': '7a5230', 'yellow': 'e0c060',
         'beige': 'd8c8a0', 'green': '507050', 'blue': '506080', 'silver': 'b0b0b8', 'orange': 'c07030', 'tan': 'c8a878', 'cream': 'efe4c8', 'gold': 'd8b050'}
def tagcol(v):
    if not v: return None
    v = v.strip().lower()
    if v.startswith('#') and len(v) in (4, 7):
        if len(v) == 4: v = '#' + ''.join(ch * 2 for ch in v[1:])
        try: return hx(v)
        except ValueError: return None
    return hx(NAMED[v]) if v in NAMED else None
def mochafy(c, t=0.5):     # a real colour pulled into the palette: its lightness kept, part of its hue too
    lum = c.mean() / 255
    base = mx(mx('s1', 'o1', lum), 'text', max(0, lum - 0.55) * 1.2)
    return base * t + (base * 0.45 + c * 0.55) * (1 - t)
SANDSTONE = mx(mx('o1', 'rose', 0.3), 'yellow', 0.18)        # Elbe sandstone, darkened by its patina

# ---------------------------------------------------------------------------------------------- mesh writer
class Mesh:
    """non-indexed triangles: position (f32 x3), uv (i16 x2, 1/8 m), colour + kind (u8 x4, sRGB)"""
    def __init__(s): s.p, s.uv, s.c = [], [], []
    def tri(s, a, b, c, col, kind, uva=(0, 0), uvb=(0, 0), uvc=(0, 0), up=None):
        if up is not None:
            n = np.cross(np.subtract(b, a), np.subtract(c, a))
            if np.dot(n, up) < 0: b, c, uvb, uvc = c, b, uvc, uvb
        s.p += [a, b, c]; s.uv += [uva, uvb, uvc]; cc = (int(col[0]), int(col[1]), int(col[2]), kind); s.c += [cc, cc, cc]
    def quad(s, a, b, c, d, col, kind, uvs=None, out=None):
        uvs = uvs or [(0, 0)] * 4
        s.tri(a, b, c, col, kind, uvs[0], uvs[1], uvs[2], up=out); s.tri(a, c, d, col, kind, uvs[0], uvs[2], uvs[3], up=out)
    def count(s): return len(s.p)

def tris_of(poly):
    out = []
    for p in polys(poly):
        if p.area < 0.05: continue
        try: t = shapely.constrained_delaunay_triangles(p)
        except Exception:
            p = p.buffer(0)
            if p.is_empty: continue
            t = shapely.constrained_delaunay_triangles(p)
        for g in getattr(t, 'geoms', [t]):
            if not g.is_empty: out.append(list(g.exterior.coords)[:3])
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
    f = ytop if callable(ytop) else (lambda x, z: ytop)
    for ring, p in rings(poly):
        u = 0.0
        for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
            L = math.hypot(x1 - x0, z1 - z0)
            if L < 0.01: continue
            out = ((z1 - z0) / L, 0, -(x1 - x0) / L)
            t0, t1 = f(x0, z0), f(x1, z1)
            mesh.quad((x0, y0, z0), (x1, y0, z1), (x1, t1, z1), (x0, t0, z0), col, kind, [(u, y0), (u + L, y0), (u + L, t1), (u, t0)], out)
            u += L
def mrr(p):
    r = p.minimum_rotated_rectangle; c = list(r.exterior.coords)[:4]
    e1 = np.subtract(c[1], c[0]); e2 = np.subtract(c[2], c[1])
    if np.linalg.norm(e1) < np.linalg.norm(e2): e1, e2 = e2, e1
    L, W = np.linalg.norm(e1), np.linalg.norm(e2)
    return np.mean(c, axis=0), L / 2, W / 2, e1 / max(L, 1e-9)

# ---------------------------------------------------------------------------------------------- read everything
print('reading...')
DET = load('detail_alt.json') + load('detail_ost.json') + load('detail_nord.json')
_seen = set(); DET = [e for e in DET if not ((e['type'], e['id']) in _seen or _seen.add((e['type'], e['id'])))]
RIV = load('river.json'); GREEN = load('green.json')
EXT = box(-2600, -2600, 6600, 2600)                                   # the modelled ground
def bbox_poly(S, W, N, E): return Polygon([loc(W, S), loc(E, S), loc(E, N), loc(W, N)]).buffer(-5)
ALT = bbox_poly(51.0420, 13.7180, 51.0610, 13.7600)                     # fetch_dresden.py's boxes
OST = bbox_poly(51.0420, 13.7600, 51.0620, 13.8230)
NORD = bbox_poly(51.0600, 13.7400, 51.0720, 13.8230)
DETAIL = unary_union([ALT] + ([OST] if load('detail_ost.json') else []) + ([NORD] if load('detail_nord.json') else [])).buffer(5.5).buffer(-0.5)

river = unary_union([g for e in RIV if (g := to_geom(e)) is not None]).intersection(EXT.buffer(-1))
river = unary_union([p for p in polys(river) if p.area > 400])
print('river area', round(river.area))
land = EXT.difference(river)

# ---------------------------------------------------------------------------------------------- the ground partition
HW = {'motorway': 16, 'trunk': 14, 'primary': 13, 'secondary': 11, 'tertiary': 9, 'unclassified': 7, 'residential': 7, 'living_street': 6,
      'service': 4.5, 'primary_link': 7, 'secondary_link': 7, 'tertiary_link': 6, 'trunk_link': 7, 'busway': 7, 'road': 6}
PW = {'pedestrian': 7, 'footway': 2.6, 'path': 2, 'cycleway': 2.6, 'steps': 2.6, 'bridleway': 2.5, 'track': 3}
roads, paving, greens, routes, trams, trees_xy, bridge_ways = [], [], [], [], [], [], []
for e in DET:
    t = e.get('tags', {})
    hw, rw = t.get('highway'), t.get('railway')
    if e['type'] == 'way' and (hw or rw == 'tram') and (t.get('bridge') and t.get('bridge') != 'no'):
        c = way_coords(e)
        if len(c) >= 2: bridge_ways.append((t, LineString(c)))
    if e['type'] == 'way' and rw == 'tram' and t.get('tunnel') != 'yes' and t.get('service') not in ('yard', 'siding', 'spur', 'crossover'):
        c = way_coords(e)
        if len(c) >= 2: trams.append(LineString(c))
    if e['type'] == 'way' and hw:
        if t.get('tunnel') in ('yes', 'building_passage') or t.get('indoor') == 'yes' or hw in ('corridor', 'proposed', 'construction', 'platform', 'elevator'): continue
        if num(t.get('layer'), 0) < 0 or t.get('location') == 'underground': continue
        if t.get('bridge') and t.get('bridge') != 'no': continue      # bridges are built in city.js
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
    if e['type'] in ('way', 'relation') and (t.get('leisure') in ('park', 'garden', 'pitch') or t.get('landuse') in ('grass', 'recreation_ground', 'meadow')):
        g = to_geom(e)
        if g is not None: greens.append(g)
    if e['type'] == 'way' and t.get('amenity') == 'parking' and not t.get('building') \
            and num(t.get('layer'), 0) >= 0 and t.get('parking') not in ('underground', 'multi-storey'):
        g = to_geom(e)
        if g is not None: paving.append(g)
    if e['type'] == 'node' and t.get('natural') == 'tree':
        trees_xy.append(loc(e['lon'], e['lat']))
woods = []
for e in GREEN:
    g = to_geom(e)
    if g is None: continue
    t = e.get('tags', {})
    if t.get('natural') == 'water': greens.append(('lake', g))
    elif t.get('landuse') == 'forest' or t.get('natural') == 'wood': woods.append(g); greens.append(g)
    else: greens.append(g)
WOOD = unary_union(woods) if woods else Polygon()
# routes for the traffic: the pieces of one street joined up, kept where the roads are drawn
def join(lines_by_key, keep):
    out = []
    for key, items in lines_by_key.items():
        u = unary_union([l for _, l in items]).intersection(keep)
        if u.is_empty: continue
        if u.geom_type not in ('LineString', 'MultiLineString'):
            u = unary_union([g for g in getattr(u, 'geoms', []) if g.geom_type in ('LineString', 'MultiLineString')])
            if u.is_empty: continue
        m = linemerge(u) if u.geom_type == 'MultiLineString' else u
        w = max(x for x, _ in items)
        for ln in getattr(m, 'geoms', [m]):
            if ln.length > 40: out.append((key, w, ln))
    return out
merged = {}
for name, one, w, hw, line in routes: merged.setdefault((name, one, hw), []).append((w, line))
INNER = DETAIL.buffer(-3)
routes = [{'c': [[round(x, 1), round(z, 1)] for x, z in ln.coords], 'w': w, 'one': one, 'k': hw} for (name, one, hw), w, ln in join(merged, INNER)]
print('routes', len(routes), 'km', round(sum(LineString(r['c']).length for r in routes) / 1000, 1))
# tram lines: each track as a path (double track: two lines); on the bridges they cross at deck height (city.js)
tl = linemerge(unary_union(trams).intersection(INNER)) if trams else None
tram_out = []
for ln in (getattr(tl, 'geoms', [tl]) if tl is not None and not tl.is_empty else []):
    if ln.geom_type == 'LineString' and ln.length > 120:
        tram_out.append([[round(x, 1), round(z, 1)] for x, z in ln.simplify(0.5).coords])
print('tram tracks', len(tram_out), 'km', round(sum(LineString(c).length for c in tram_out) / 1000, 1))
lakes = unary_union([g[1] for g in greens if isinstance(g, tuple)]).intersection(land)
greens = [g for g in greens if not isinstance(g, tuple)]
print('ground: union...')
ROAD = unary_union(roads).intersection(land).intersection(DETAIL)
lakes = lakes.difference(ROAD)
PAVE = unary_union(paving).intersection(land).intersection(DETAIL).difference(ROAD).difference(lakes)
GRASS = unary_union(greens).intersection(land).difference(ROAD).difference(PAVE).difference(lakes)
# the banks: where the meadows (or open ground) meet the Elbe, a slope runs down to the water; streets and paving
# keep a quay wall
BANK = river.buffer(BANK_W, join_style='mitre').difference(river).intersection(land).difference(ROAD.buffer(1)).difference(PAVE.buffer(1))
BANK = unary_union([p for p in polys(BANK.buffer(-0.3).buffer(0.3)) if p.area > 30])
GRASS = GRASS.difference(BANK)
GROUND = land.difference(ROAD).difference(PAVE).difference(GRASS).difference(lakes).difference(BANK)
ground = Mesh()
for poly, kind, col in ((GROUND, 0, mx('s1', 'o0', 0.35)), (ROAD, 1, mx('crust', 's0', 0.5)), (PAVE, 2, mx('o1', 'text', 0.25)),
                        (GRASS, 3, mx('green', 's1', 0.6)), (lakes, 4, mx('base', 'blue', 0.2))):
    flat(ground, poly, 0.0, col, kind)
flat(ground, box(-30000, -30000, 30000, 30000).difference(EXT), 0.0, mx('s1', 'o0', 0.35), 0)
# the slope: its height from the distance to the water; its edge points sit either on the river (low) or on land (0)
RB = river.boundary
def bank_y(x, z):
    d = RB.distance(Point(x, z))
    k = min(1.0, d / BANK_W)
    return (WATER_Y + 0.5) * (1 - k * k * (3 - 2 * k))
bank_col = mx(mx('green', 's1', 0.62), 'o0', 0.12)
for a, b, c in tris_of(shapely.segmentize(BANK, 3.0)):
    ground.tri((a[0], bank_y(*a), a[1]), (b[0], bank_y(*b), b[1]), (c[0], bank_y(*c), c[1]), bank_col, 3, (a[0], a[1]), (b[0], b[1]), (c[0], c[1]), up=(0, 1, 0))
print('ground tris', ground.count() // 3, 'bank m2', round(BANK.area))

# ---------------------------------------------------------------------------------------------- bridges
# one straight crossing from bank to bank per bridge, from its mapped ways
def bridge_kind(name):
    n = (name or '').lower()
    for key, k in (('augustus', 'augustus'), ('loschwitz', 'blaueswunder'), ('blaues wunder', 'blaueswunder'), ('waldschl', 'waldschloesschen'),
                   ('marienbr', 'marien'), ('albertbr', 'albert'), ('carola', 'carola')):
        if key in n: return k
    return 'road'
groups = {}
for t, line in bridge_ways:
    if not line.intersects(river): continue
    name = t.get('name') or t.get('bridge:name') or ''
    k = bridge_kind(name)
    if k == 'road' and t.get('railway') in ('rail',): k = 'rail'
    groups.setdefault((k, name if k == 'road' else k), []).append((t, line))
bridge_out = []
for (k, name), items in groups.items():
    u = unary_union([l for _, l in items])
    m = linemerge(u) if u.geom_type == 'MultiLineString' else u
    best = None
    for ln in getattr(m, 'geoms', [m]):
        wet = ln.intersection(river)
        if wet.length < 40: continue
        segs = [wet] if wet.geom_type == 'LineString' else [g for g in wet.geoms if g.geom_type == 'LineString']
        a = segs[0].coords[0]; b = segs[-1].coords[-1]
        if best is None or wet.length > best[2]: best = (a, b, wet.length, ln)
    if best is None: continue
    (ax, az), (bx, bz), L, full = best
    # stretch the crossing 14 m onto each bank (the abutments) and keep a little width from all its ways
    dx, dz = bx - ax, bz - az; D = math.hypot(dx, dz) or 1; dx /= D; dz /= D
    ax, az, bx, bz = ax - dx * 14, az - dz * 14, bx + dx * 14, bz + dz * 14
    if bx < ax: ax, az, bx, bz = bx, bz, ax, az
    tram = any(t.get('railway') == 'tram' for t, _ in items) or any(t.get('railway') == 'tram' for t, l in bridge_ways if l.distance(LineString([(ax, az), (bx, bz)])) < 8)
    # how far the mapped bridge reaches beyond the crossing on each side (the Waldschlösschenbrücke runs on over the
    # meadows): city.js carries the deck on to there
    ux, uz = (bx - ax) / (math.hypot(bx - ax, bz - az) or 1), (bz - az) / (math.hypot(bx - ax, bz - az) or 1)
    s = [(x - ax) * ux + (z - az) * uz for x, z in full.coords]
    pre, post = max(0.0, -min(s)), max(0.0, max(s) - math.hypot(bx - ax, bz - az))
    bridge_out.append({'name': name or k, 'k': k, 'a': (ax, az), 'b': (bx, bz), 'tram': tram, 'pre': pre if pre > 8 else 0, 'post': post if post > 8 else 0})
# the two railway bridges by the Marienbrücke stand beside it: one crossing for them
# (and the unnamed tram ways on a named bridge are that bridge: the named one wins)
bridge_out = sorted(bridge_out, key=lambda b: (b['k'] in ('road', 'rail'), -math.hypot(b['b'][0] - b['a'][0], b['b'][1] - b['a'][1])))
keep = []
for b in bridge_out:
    mid = ((b['a'][0] + b['b'][0]) / 2, (b['a'][1] + b['b'][1]) / 2)
    near = [o for o in keep if math.hypot(mid[0] - o['mid'][0], mid[1] - o['mid'][1]) < 40]
    if near:
        near[0]['tram'] = near[0]['tram'] or b['tram']; continue
    b['mid'] = mid; keep.append(b)
bridge_out = keep
for b in bridge_out: print('bridge', b['name'], b['k'], [round(v) for v in b['a'] + b['b']], 'tram' if b['tram'] else '')
BRIDGE_ZONE = unary_union([LineString([b['a'], b['b']]).buffer(15) for b in bridge_out]) if bridge_out else Polygon()

# ---------------------------------------------------------------------------------------------- quay walls and the water's edge
walls_m = Mesh()
sand = mx(SANDSTONE, 'o1', 0.25)
BANKB = BANK.buffer(0.6)
EDGE = unary_union([LineString(r.coords) for p in polys(river) for r in [p.exterior] + list(p.interiors)]).difference(EXT.exterior.buffer(3))
for ln in getattr(EDGE, 'geoms', [EDGE]):
    c = list(shapely.segmentize(ln, 4.0).coords)
    for (x0, z0), (x1, z1) in zip(c, c[1:]):
        L = math.hypot(x1 - x0, z1 - z0)
        if L < 0.01: continue
        mxp, mzp = (x0 + x1) / 2, (z0 + z1) / 2
        nx, nz = (z1 - z0) / L, -(x1 - x0) / L
        if river.contains(Point(mxp - nx * 0.5, mzp - nz * 0.5)): nx, nz = -nx, -nz
        top0 = WATER_Y + 0.5 if BANKB.contains(Point(x0, z0)) else 0.0
        top1 = WATER_Y + 0.5 if BANKB.contains(Point(x1, z1)) else 0.0
        walls_m.quad((x0, WATER_Y - 4, z0), (x1, WATER_Y - 4, z1), (x1, top1, z1), (x0, top0, z0), sand, 5, [(0, WATER_Y - 4), (L, WATER_Y - 4), (L, top1), (0, top0)], (nx, 0, nz))
print('walls tris', walls_m.count() // 3)

# ---------------------------------------------------------------------------------------------- buildings
def collect(elems):
    items = []
    for e in elems:
        t = e.get('tags', {})
        isb, isp = 'building' in t and t.get('building') != 'no', 'building:part' in t and t.get('building:part') != 'no'
        if not (isb or isp) or e['type'] not in ('way', 'relation'): continue
        if t.get('location') == 'underground' or t.get('building') in ('construction',): continue
        g = to_geom(e)
        if g is None or g.is_empty or g.area < (0.3 if isp else 4): continue
        rp = g.representative_point()
        if not EXT.contains(rp): continue
        items.append({'id': e['id'], 't': t, 'g': g, 'part': isp, 'rp': rp})
    return items
B = collect(DET)
seen = set(); B = [b for b in B if not (b['id'] in seen or seen.add(b['id']))]
# built by hand in city.js (their outlines, parts and all, leave the map): found by a point inside each
HAND_LL = {'Frauenkirche': (51.05186, 13.74157), 'Yenidze': (51.05893, 13.72668), 'Kreuzkirche': (51.04875, 13.73888), 'Semperoper': (51.05448, 13.73522), 'Residenzschloss': (51.05308, 13.73700), 'Georgenbau': (51.05299, 13.73807), 'Albertinum': (51.05236, 13.74386), 'Hofkirche': (51.053486, 13.737333), 'Neues Rathaus': (51.047681, 13.740284)}
# kept in the map, but outlined for the HUD and given to city.js for what it adds (the Rathausmann, the Kronentor's crown,
# the Kunstakademie's glass dome, the Fürstenzug, the Semperoper's quadriga)
SITE_ID = {'Semperoper': 242305584, 'Zwinger': 4283218, 'Residenzschloss': 5764, 'Hofkirche': 14879154, 'Kunstakademie': 5761,
           'Neues Rathaus': 5789, 'Kreuzkirche': 1087238064, 'Albertinum': 23059208, 'Langer Gang': 23057817, 'Japanisches Palais': 6169,
           'Kronentor': 192745235, 'Hausmannsturm': 23057821, 'Rathausturm': 23071426, 'Gläserne Manufaktur': 120520646, 'Ständehaus': 5760}
# map outlines and parts replaced by city.js: the Brühlsche Terrasse's buildings, built by hand with the terrace itself
# (the Kunstakademie with every part of it, its glass dome, the "Zitronenpresse", and the Sekundogenitur)
HAND_ID = {23059005: 'Zitronenpresse', 5761: 'Kunstakademie', 23058986: 'Sekundogenitur'}
def at_point(la, lo, parts=False):
    p = Point(loc(lo, la))
    hit = [b for b in B if b['part'] == parts and b['g'].buffer(1.5).contains(p)]
    return max(hit, key=lambda b: b['g'].area) if hit else None
HAND = {}
for name, (la, lo) in HAND_LL.items():
    b = at_point(la, lo)
    if b: HAND[b['id']] = name
    else: print('not found:', name)
HAND.update(HAND_ID)
# whole precincts built by hand in city.js (the Zwinger: every gallery and pavilion inside its outer ring)
ZONES = [Polygon([(-464.8, -71.9), (-452.9, -110.7), (-438.5, -120.0), (-448.1, -133.6), (-458.6, -149.7), (-466.2, -166.6), (-482.8, -187.4), (-493.2, -203.6), (-502.2, -219.5),
                  (-513.8, -221.9), (-544.0, -228.8), (-565.4, -232.4), (-591.8, -224.3), (-621.0, -191.8), (-636.0, -150.0), (-604.4, -86.0), (-570.0, -34.0), (-530.3, -34.1),
                  (-516.5, -27.7), (-495.6, -27.5), (-481.2, -36.9), (-472.1, -67.8)]).buffer(2.0),
         # the Residenzschloss with its courts (the cushion roof over the Kleiner Hof is a part of its own) and the Albertinum
         Polygon([(-339.8, -24.7), (-346.3, -29.3), (-340.4, -57.6), (-361.7, -59.9), (-360.4, -71.5), (-384.6, -70.2), (-383.9, -77.2), (-379.5, -76.9), (-374.9, -144.6), (-263.8, -131.9), (-283.7, -61.7), (-288.5, -14.1)]).buffer(1.0),
         Polygon([(174.7, -80.1), (206.0, -47.4), (210.0, -51.1), (223.0, -37.1), (248.8, -0.7), (213.2, 42.6), (183.6, 11.0), (140.2, -35.0)]).buffer(1.0)]
HAND_ZONE = unary_union([b['g'].buffer(0.8) for b in B if b['id'] in HAND and not b['part']] + ZONES)
parts = [b for b in B if b['part']]
tree = shapely.STRtree([b['rp'] for b in parts])
print('buildings + parts', len(B), 'parts', len(parts))

def heights(t, g):
    h = num(t.get('height')) or num(t.get('building:height'))
    lv = num(t.get('building:levels'))
    rh = num(t.get('roof:height'))
    rl = num(t.get('roof:levels'))
    mh = num(t.get('min_height')) or ((num(t.get('building:min_level')) or 0) * 3.2)
    shape = (t.get('roof:shape') or 'flat').lower()
    if shape in ('3dr',): shape = 'hipped'
    if h is None:
        if lv is not None: h = mh + lv * 3.2 + (rh or (rl or 0) * 3.0) + (0 if shape == 'flat' else 3.0 if rh is None else 0)
        else:
            k = t.get('building', 'yes')
            base = {'house': 9, 'detached': 9, 'residential': 16, 'apartments': 18, 'office': 18, 'commercial': 15, 'retail': 8, 'church': 18,
                    'garage': 3, 'garages': 3, 'shed': 3, 'kiosk': 3, 'roof': 5, 'train_station': 14, 'hut': 3, 'toilets': 3, 'service': 4,
                    'transportation': 6, 'industrial': 9, 'warehouse': 9}.get(k, 14)
            h = mh + base * (0.85 + 0.35 * ((hash((round(g.centroid.x), round(g.centroid.y))) % 1000) / 1000))
    # Dresden's old town has steep roofs; an unmapped roof on a block of flats is still mostly a pitched one
    if shape == 'flat' and t.get('roof:shape') is None and t.get('building') in ('apartments', 'residential', 'house', 'detached', 'yes') and h - mh < 26 and g.area < 900 and not b_part(t):
        shape = 'hipped' if g.area > 120 else 'gabled'
        if rh is None: rh = min(max(3.0, (h - mh) * 0.28), 7)
    if rh is None: rh = 0 if shape == 'flat' else min(max(2.5, (h - mh) * 0.25), 8)
    rh = min(rh, max(0, h - mh - 0.5)) if shape != 'flat' else 0
    return mh, h - rh, h, shape
def b_part(t): return 'building:part' in t

def roof(mesh, g, yw, yt, shape, t, rcol, rkind, wcol, wkind, y0):
    rh = yt - yw
    # a courtyard block (the Schloss, the Zwinger) or a strongly bent outline gets a hipped roof along its wings: a
    # pyramid, dome or one ridge across the whole would roof over the courtyard (only a guessed roof: a mapped one, like
    # the Kreuzkirche's skillions and apse, is drawn as mapped)
    holes = any(len(p.interiors) for p in polys(g))
    bent = g.area < 0.6 * g.minimum_rotated_rectangle.area
    if (holes and shape not in ('flat', '')) or (bent and t.get('roof:shape') is None and shape in ('gabled', 'saltbox', 'gambrel', 'side_hipped', 'apse_gabled', 'skillion', 'pyramidal', 'cone')):
        shape = 'hipped'
    if shape in ('flat', '') or rh < 0.3:
        walls(mesh, g, y0, yw, wcol, wkind); flat(mesh, g, yw, rcol, rkind); return
    if shape in ('pyramidal', 'cone'):
        walls(mesh, g, y0, yw, wcol, wkind)
        for p in polys(g):
            c = p.centroid; ring = list(orient(p, 1.0).exterior.coords)
            for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
                mesh.tri((x0, yw, z0), (x1, yw, z1), (c.x, yt, c.y), rcol, rkind, up=((x0 + x1) / 2 - c.x, 0.5, (z0 + z1) / 2 - c.y))
        return
    if shape in ('dome', 'round', 'onion'):
        walls(mesh, g, y0, yw, wcol, wkind)
        for p in polys(g):
            c = p.centroid; ring = list(orient(shapely.segmentize(p, 1.5), 1.0).exterior.coords); N = 6
            prof = [(math.cos(a), math.sin(a)) for a in np.linspace(0, math.pi / 2, N + 1)]
            if shape == 'onion': prof = [(1.0, 0), (1.18, 0.25), (1.05, 0.5), (0.6, 0.78), (0.2, 0.93), (0.0, 1.0)]
            for (s0, h0), (s1, h1) in zip(prof, prof[1:]):
                for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
                    P = lambda x, z, s_, h_: (c.x + (x - c.x) * s_, yw + rh * h_, c.y + (z - c.y) * s_)
                    mesh.quad(P(x0, z0, s0, h0), P(x1, z1, s0, h0), P(x1, z1, s1, h1), P(x0, z0, s1, h1), rcol, rkind, None, ((x0 + x1) / 2 - c.x, 0.6, (z0 + z1) / 2 - c.y))
        return
    if shape == 'skillion':
        d = num(t.get('roof:direction')) or 0
        dx, dz = bearing_vec(d)
        pr = [x * dx + z * dz for p in polys(g) for x, z in p.exterior.coords]
        lo, hi = min(pr), max(pr)
        f = lambda x, z: yt - rh * ((x * dx + z * dz) - lo) / max(hi - lo, 0.1)
        walls(mesh, g, y0, f, wcol, wkind)
        for a, b, c in tris_of(g): mesh.tri((a[0], f(*a), a[1]), (b[0], f(*b), b[1]), (c[0], f(*c), c[1]), rcol, rkind, up=(0, 1, 0))
        return
    cen, hl, hw_, ax = mrr(g)
    if shape in ('gabled', 'saltbox', 'gambrel', 'side_hipped', 'apse_gabled'):
        across = (t.get('roof:orientation') == 'across')
        u = ax if not across else np.array([-ax[1], ax[0]])
        v = np.array([-u[1], u[0]]); half = hw_ if not across else hl
        if half < 0.5: walls(mesh, g, y0, yw, wcol, wkind); flat(mesh, g, yw, rcol, rkind); return
        f = lambda x, z: yw + rh * max(0.0, 1 - abs((x - cen[0]) * v[0] + (z - cen[1]) * v[1]) / half)
        ridge = LineString([tuple(cen - u * 5000), tuple(cen + u * 5000)])
        try: pieces = polys(unary_union(list(shapely.ops.split(g, ridge).geoms)))
        except Exception: pieces = polys(g)
        walls(mesh, unary_union(pieces) if pieces else g, y0, f, wcol, wkind)
        for pc in pieces:
            for a, b, c in tris_of(pc): mesh.tri((a[0], f(*a), a[1]), (b[0], f(*b), b[1]), (c[0], f(*c), c[1]), rcol, rkind, up=(0, 1, 0))
        return
    walls(mesh, g, y0, yw, wcol, wkind)
    hw_ = min(hw_, 1.1 * g.area / max(g.length, 1e-6))   # the half width of a wing, not of the whole block
    frac = {'mansard': 0.45, 'half-hipped': 0.9}.get(shape, 0.97)
    inner = g.buffer(-hw_ * frac, join_style='mitre')
    if inner.is_empty or inner.area < 0.05: inner = g.buffer(-hw_ * 0.6, join_style='mitre')
    if inner.is_empty: roof(mesh, g, yw, yt, 'pyramidal', t, rcol, rkind, wcol, wkind, yw); return
    band = g.difference(inner); ib = inner.boundary
    def fh(x, z): return yt if ib.distance(Point(x, z)) < 0.05 else yw
    for a, b, c in tris_of(band): mesh.tri((a[0], fh(*a), a[1]), (b[0], fh(*b), b[1]), (c[0], fh(*c), c[1]), rcol, rkind, up=(0, 1, 0))
    flat(mesh, inner, yt, rcol, rkind)

import shapely.ops
city = Mesh()
n_drawn = n_skip = 0
OLD_TOWN = Polygon([loc(13.7300, 51.0565), loc(13.7480, 51.0565), loc(13.7480, 51.0470), loc(13.7300, 51.0470)])   # sandstone country
HIST = ('church', 'cathedral', 'palace', 'castle', 'historic', 'museum', 'public', 'government', 'civic', 'chapel', 'theatre')
HOF_TOWER = Point(-259.0, -199.0).buffer(9)   # the Hofkirche tower's axis, from the mapped parts
# Thinning at the edge (keeps data/dresden.bin under GitHub's 50 MB): beyond THIN_R from the Frauenkirche, and more than
# KEEP_R from any sight of the tour, outlines are simplified, sheds and garages are left out and the undersides of raised
# parts are not drawn. Seen from the tour's cameras these buildings are far away and small.
THIN_R, KEEP_R, THIN_TOL, THIN_MIN = 800.0, 250.0, 1.2, 25.0
_keep_pts = [Point(loc(lon, lat)) for lat, lon in HAND_LL.values()] + [b['rp'] for b in B if b['id'] in set(SITE_ID.values())]
KEEP = unary_union([q.buffer(KEEP_R) for q in _keep_pts] + [Point(0, 0).buffer(THIN_R)])
items = []
n_thin = n_shed = 0
for b in B:
    t, g = b['t'], b['g']
    b['thin'] = not KEEP.contains(b['rp'])
    if b['thin']:
        if not b['part'] and g.area < THIN_MIN and t.get('building') not in HIST: n_shed += 1; continue
        g2 = g.simplify(THIN_TOL, preserve_topology=True)
        if not g2.is_empty and g2.is_valid and g2.area > 0.6 * g.area: g = g2; n_thin += 1
    if river.buffer(-2).contains(b['rp']) or BRIDGE_ZONE.contains(b['rp']): n_skip += 1; continue
    if b['id'] in HAND or HAND_ZONE.contains(b['rp']): continue
    if not b['part']:
        idx = tree.query(g)
        inside = [parts[i] for i in idx if g.buffer(0.5).contains(parts[i]['rp'])]
        # the parts draw their own share; what the map left without parts (the Kunstakademie has them only round its
        # dome) is the outline's, at the outline's height; slivers between parts are dropped
        if inside:
            g = g.difference(unary_union([p['g'] for p in inside]).buffer(0.05)).buffer(-0.4, join_style='mitre').buffer(0.4, join_style='mitre')
            g = unary_union([p for p in polys(g) if p.area > 8])
            if g.is_empty: continue
    mh, yw, yt, shape = heights(t, g)
    # a round stair tower of the old town mapped without its cap (the Schloss's Wendelsteine are cylinders with a flat
    # top in the map): it gets the welsche Haube it wears, set on top of its walls
    if b['part'] and OLD_TOWN.contains(b['rp']) and g.area < 120 and (t.get('roof:shape') or '3dr') in ('3dr', 'flat') \
            and 4 * math.pi * g.area / g.length ** 2 > 0.85:
        r_ = math.sqrt(g.area / math.pi); shape = 'onion'; yw = yt; yt = yt + 1.9 * r_
    # the Hofkirche's tower above 15 m is built by hand in city.js (the map has its open stages as rings of columns)
    if b['part'] and mh >= 14 and HOF_TOWER.contains(b['rp']): continue
    items.append({'b': b, 'g': g, 'mh': mh, 'yw': yw, 'yt': yt, 'shape': shape})
# Two volumes in the same place at the same height would z-fight (OSM often has a building twice, as two overlapping
# outlines, or parts that overlap): the taller one keeps the shared ground, the lower one is cut back to the rest.
items.sort(key=lambda it: -it['yt'])
itree = shapely.STRtree([it['g'] for it in items])
n_cut = 0
for k, it in enumerate(items):
    for j in itree.query(it['g']):
        if j >= k: continue
        o = items[j]
        # only walls that stand in the same place at the same height fight; a part set on top of another (a spire on
        # its tower, whose roofs overlap a little) is no overlap
        if o['g'].is_empty or min(o['yw'], it['yw']) - max(o['mh'], it['mh']) < 1.0: continue
        try: inter = it['g'].intersection(o['g']).area
        except Exception: continue
        if inter > 0.5:
            it['g'] = it['g'].difference(o['g'].buffer(0.02)); n_cut += 1
            if it['g'].is_empty: break
    it['g'] = unary_union([p for p in polys(it['g']) if p.area > 0.5]) if not it['g'].is_empty else it['g']
STAT = {}; VSTAT = {}
for it in items:
    b, g, mh, yw, yt, shape = it['b'], it['g'], it['mh'], it['yw'], it['yt'], it['shape']
    if g.is_empty: continue
    t = b['t']
    if not b['part']: n_drawn += 1
    wc = tagcol(t.get('building:colour') or t.get('colour')); rc = tagcol(t.get('roof:colour'))
    hist = t.get('building') in HIST or t.get('historic') or (b['part'] and OLD_TOWN.contains(b['rp']) and t.get('building:part') in ('historic', 'tower', 'yes', 'roof'))
    old = OLD_TOWN.contains(b['rp'])
    if wc is not None: wcol = mochafy(wc)
    elif hist or (old and yt > 14): wcol = mx(SANDSTONE, 'o1', rnd.random() * 0.35)
    else:
        r = rnd.random()
        wcol = mx(mx('s1', 'o0', r * 0.6), 'peach', rnd.random() * 0.12) if yt < 50 else mx(mx('o0', 'sky', 0.15), 'o1', r * 0.5)
    if rc is not None: rcol = mochafy(rc, 0.4)
    elif shape != 'flat': rcol = mx(mx('maroon', 's1', 0.55), 'peach', rnd.random() * 0.15)    # Dresden's red tile roofs
    else: rcol = mx(wcol, 'crust', 0.35)
    wkind = 18 if (hist or (old and wc is None and yt > 14)) else 15 if (yt >= 50 and wc is None) else (17 if t.get('window') == 'no' or (b['part'] and g.area < 25) else 10)
    n0 = city.count()
    roof(city, g, yw, yt, shape, t, rcol, 11, wcol, wkind, mh)
    if mh > 0.5 and not b['thin']: flat(city, g, mh, wcol, 17, up=-1)
    _d = b['rp'].distance(Point(0, 0)); _k = min(int(_d // 500), 8); VSTAT[_k] = VSTAT.get(_k, 0) + city.count() - n0
print('overlaps cut', n_cut, 'thinned', n_thin, 'sheds dropped', n_shed)
print('city verts by 500 m ring', sorted(VSTAT.items()))
# the check: no building from the map may still stand inside what city.js builds by hand
REITER = Point(loc(13.741308, 51.058112)).buffer(4.5)
AUDIT = [(HAND[b['id']], b['g']) for b in B if b['id'] in HAND and not b['part']] + [('reiter', REITER)]
for name, zg in AUDIT:
    for it in items:
        if it['g'].is_empty: continue
        a = it['g'].intersection(zg).area
        if a > 2: print('AUDIT', name, it['b']['id'], it['b']['t'].get('name', ''), round(a), 'm2', 'h', round(it['yt']))
print('city tris', city.count() // 3, 'drawn', n_drawn, 'skipped', n_skip)

# ---------------------------------------------------------------------------------------------- trees
TREES = []
for x, z in trees_xy:
    if land.contains(Point(x, z)) and not BANK.contains(Point(x, z)): TREES.append([round(x, 1), round(z, 1), round(0.8 + rnd.random() * 0.6, 2)])
tt = shapely.STRtree([Point(p) for p in trees_xy]) if trees_xy else None
bld = unary_union([b['g'] for b in B if not b['part']]).buffer(2)
for p in polys(GRASS):
    if p.area < 600: continue
    minx, minz, maxx, maxz = p.bounds
    inwood = WOOD.intersects(p) and WOOD.intersection(p).area > 0.5 * p.area
    n = int(p.area / (150.0 if inwood else 420.0))
    tries = 0
    while n > 0 and tries < n * 4 + 40:
        tries += 1
        x, z = rnd.uniform(minx, maxx), rnd.uniform(minz, maxz); q = Point(x, z)
        if not p.contains(q) or bld.contains(q): continue
        if tt is not None and any(Point(trees_xy[i]).distance(q) < 6 for i in tt.query(q.buffer(6))): n -= 1; continue
        TREES.append([round(x, 1), round(z, 1), round(0.7 + rnd.random() * 0.7, 2)]); n -= 1
print('trees', len(TREES))

# ---------------------------------------------------------------------------------------------- filler blocks beyond the mapped area
FILL = []
blocked = unary_union([river.buffer(25), GRASS, lakes, DETAIL.buffer(10), WOOD])
prep = shapely.prepared.prep(blocked)
for i in range(90000):
    if len(FILL) >= 9000: break
    x, z = rnd.uniform(-2550, 6550), rnd.uniform(-2550, 2550)
    if prep.contains(Point(x, z)): continue
    w, d = 12 + rnd.random() * 22, 12 + rnd.random() * 22
    if prep.intersects(box(x - w / 2, z - d / 2, x + w / 2, z + d / 2)): continue
    h = 9 + rnd.random() * 10 + rnd.random() ** 3 * 14
    FILL.append([round(x, 1), round(z, 1), round(w, 1), round(d, 1), round(h, 1), round((rnd.random() - 0.5) * 0.5 if rnd.random() < 0.5 else 0, 3)])
print('filler', len(FILL))

# ---------------------------------------------------------------------------------------------- the landmarks for city.js and the HUD
LANDMARKS = {}
def info(b, name):
    cen, hl, hw_, ax = mrr(b['g'])
    pp = [o for o in B if o['part'] and b['g'].buffer(1).contains(o['rp'])]
    top = max([heights(o['t'], o['g'])[2] for o in pp] + [heights(b['t'], b['g'])[2]])
    return {'x': round(cen[0], 1), 'z': round(cen[1], 1), 'l': round(2 * hl, 1), 'w': round(2 * hw_, 1), 'ax': [round(ax[0], 4), round(ax[1], 4)],
            'h': round(top, 1), 'name': b['t'].get('name', ''), 'pts': ring_pts(max(polys(b['g']), key=lambda p: p.area))}
for b in B:
    if b['id'] in HAND: LANDMARKS[HAND[b['id']]] = info(b, HAND[b['id']])
BYID = {b['id']: b for b in B}
for name, i in SITE_ID.items():
    b = BYID.get(i)
    if b is None: print('site not found:', name); continue
    LANDMARKS[name] = info(b, name)
for k, v in LANDMARKS.items(): print('landmark', k, {kk: vv for kk, vv in v.items() if kk not in ('pts',)})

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
for name, m in (('ground', ground), ('walls', walls_m), ('city', city), ('river', riv)):
    p, uv, c = pack(m)
    ent = {'n': int(len(p))}
    for key, arr in (('p', p), ('uv', uv), ('c', c)):
        while len(blob) % 4: blob.append(0)
        ent[key] = len(blob); blob += arr.tobytes()
    layers[name] = ent
    print(name, len(p), 'verts')
open(os.path.join(OUT, 'data', 'dresden.bin'), 'wb').write(bytes(blob))
def rb(b):
    (ax, az), (bx, bz) = b['a'], b['b']
    return {'name': b['name'], 'k': b['k'], 'x': round(ax, 2), 'z': round(az, 2), 'ang': round(math.atan2(-(bz - az), bx - ax), 5), 'len': round(math.hypot(bx - ax, bz - az), 2), 'tram': b['tram'], 'pre': round(b['pre'], 1), 'post': round(b['post'], 1)}
# the river's middle line, from west to east, for the steamers (sampled across the water every 40 m)
mid = []
for x in range(-2560, 6560, 40):
    cut = LineString([(x, -2600), (x, 2600)]).intersection(river)
    segs = [g for g in getattr(cut, 'geoms', [cut]) if g.geom_type == 'LineString' and g.length > 40]
    if not segs: continue
    s = max(segs, key=lambda g: g.length); c = s.interpolate(0.5, normalized=True)
    mid.append([round(c.x, 1), round(c.y, 1), round(s.length, 1)])
meta = {
    'note': 'Dresden from OpenStreetMap, (c) OpenStreetMap contributors, ODbL. Built by tools/osm/dresden.py',
    'origin': [LAT0, LON0], 'buildings': n_drawn, 'water': WATER_Y, 'layers': layers, 'bridges': [rb(b) for b in bridge_out],
    'landmarks': LANDMARKS, 'detail': [[[round(x, 1), round(z, 1)] for x, z in p.exterior.coords][:-1] for p in polys(DETAIL)],
    'trees': TREES, 'filler': FILL, 'routes': routes, 'trams': tram_out, 'elbe': mid,
}
json.dump(meta, open(os.path.join(OUT, 'data', 'dresden.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
print('bin MB', round(len(blob) / 1e6, 2), 'json MB', round(os.path.getsize(os.path.join(OUT, 'data', 'dresden.json')) / 1e6, 2))

# ---------------------------------------------------------------------------------------------- debug plan
try:
    from PIL import Image, ImageDraw
    X0, Z0, X1, Z1, S_ = -2000, -1600, 5400, 1600, 0.45
    im = Image.new('RGB', (int((X1 - X0) * S_), int((Z1 - Z0) * S_)), (30, 30, 46)); dr = ImageDraw.Draw(im)
    T = lambda x, z: ((x - X0) * S_, (z - Z0) * S_)
    def fill(g, col):
        for p in polys(g):
            dr.polygon([T(*q) for q in p.exterior.coords], fill=col)
            for r in p.interiors: dr.polygon([T(*q) for q in r.coords], fill=(30, 30, 46))
    clip = box(X0, Z0, X1, Z1)
    fill(GRASS.intersection(clip), (80, 110, 80)); fill(BANK.intersection(clip), (120, 150, 90)); fill(PAVE.intersection(clip), (120, 120, 140)); fill(ROAD.intersection(clip), (20, 20, 30))
    fill(river.intersection(clip), (60, 80, 150))
    for b in B:
        if clip.contains(b['rp']) and not b['part']:
            for p in polys(b['g']): dr.polygon([T(*q) for q in p.exterior.coords], outline=(220, 200, 160) if b['id'] in HAND else (180, 180, 200))
    for c in tram_out: dr.line([T(*q) for q in c], fill=(250, 220, 90), width=1)
    for bo in bridge_out: dr.line([T(*bo['a']), T(*bo['b'])], fill=(250, 120, 80), width=4)
    dr.ellipse([T(-6, -6), T(6, 6)], fill=(255, 0, 0))
    im.save(os.path.join(CACHE, 'plan_dresden.png'))
except Exception as ex:
    print('plan failed', ex)
