"""Bakes light for Santa's Hut Baked with Cycles.

Run headless:  blender -b --factory-startup --python tools/bake/bake_santahut.py -- [--quick]
Reads  tools/_out/bake/santahut_scene.bin   (written by the wallpaper's ?export=1 mode via serve.py)
Writes tools/_out/bake/sh_*.npy             (packed into the wallpaper by pack_santahut.py)

The cabin's static geometry (the receivers) is split until no edge is longer than MAXEDGE, and every triangle corner
gets, as plain light factors in the units of the page's own lights:
  sun     16 sun positions along the day (the page's setTimeOfDay path): 1 = the sun reaches it through a window
  sky     sky visibility with bounce light, relative to an open field (1 = as much sky light as outdoors)
  steady  light of the lamps, the candle arches, the glowing lamps and the light-string bulbs, with shadows and bounce
  fire    the same for the flickering lights (the fireplace, the stove, the Advent wreath), which the page modulates
Night values are calibrated so that the page can add diffuseColor * value, like three.js's own point lights would.
"""
import bpy, json, math, struct, sys, time
import numpy as np
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
QUICK = '--quick' in ARGS
ROOT = __file__.replace('\\', '/').rsplit('/tools/', 1)[0]
OUT = ROOT + '/tools/_out/bake/'
NKEYS = 16
MAXEDGE = {'flat': 2.5, 'smooth': 3.0}       # units of 10 cm
SPP = dict(sun=24, sky=96, night=128, test=256) if QUICK else dict(sun=96, sky=512, night=1024, test=1024)
BULBK = 1.0                                   # the bulbs together give as much light as the fill lights they replace
T0 = time.time()
log = lambda *a: print(f'[{time.time() - T0:7.1f}s]', *a, flush=True)

raw = open(OUT + 'santahut_scene.bin', 'rb').read()
hl = struct.unpack('<I', raw[:4])[0]
H = json.loads(raw[8:8 + hl]); F = np.frombuffer(raw, dtype='<f4', offset=8 + hl)
arr = lambda r: F[r[0]:r[0] + r[1]].astype(np.float64)
to_bl = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)       # three (x,y,z) -> blender (x,-z,y)


def sun_dir(p):
    """The page's setTimeOfDay(p) sun direction, in Blender axes."""
    e = 0.82 * math.sin(2 * math.pi * (p - 0.25)); az = 2 * math.pi * p + H['sunAz']; c = math.sqrt(1 - e * e)
    x, y, z = math.cos(az) * c, e, math.sin(az) * c
    return Vector((x, -z, y))


KEY_P = [0.25 + (k + 0.5) / NKEYS * 0.5 for k in range(NKEYS)]

# ---------- scene setup ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'OPTIX'; prefs.get_devices()
for d in prefs.devices: d.use = d.type == 'OPTIX'
sc.cycles.device = 'GPU'
sc.cycles.max_bounces = 4; sc.cycles.diffuse_bounces = 4; sc.cycles.glossy_bounces = 0; sc.cycles.transmission_bounces = 0
sc.cycles.use_light_tree = True
sc.world = bpy.data.worlds.new('W'); sc.world.use_nodes = True
bg = sc.world.node_tree.nodes['Background']


def mesh_obj(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.astype(np.float32).ravel())
    nf = len(faces)
    me.loops.add(nf * 3); me.loops.foreach_set('vertex_index', faces.astype(np.int32).ravel())
    me.polygons.add(nf); me.polygons.foreach_set('loop_start', np.arange(0, nf * 3, 3, dtype=np.int32))
    me.polygons.foreach_set('loop_total', np.full(nf, 3, np.int32))
    me.update()
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    return ob


def add_col(ob, name, cols):
    ca = ob.data.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
    ca.data.foreach_set('color', np.concatenate([cols, np.ones((len(cols), 1))], 1).astype(np.float32).ravel())


ALB = []          # value nodes that switch the albedo between the day colour (0) and the night colour (1)
def diffuse_mat(name, two=True, rgb=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 1.0
    if rgb is not None:
        bsdf.inputs['Base Color'].default_value = (*rgb, 1); return m
    a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'Col'
    if not two:
        nt.links.new(a.outputs['Color'], bsdf.inputs['Base Color']); return m
    b = nt.nodes.new('ShaderNodeAttribute'); b.attribute_name = 'Col2'
    v = nt.nodes.new('ShaderNodeValue'); v.outputs[0].default_value = 0.0; ALB.append(v)
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'
    nt.links.new(v.outputs[0], mx.inputs['Factor']); nt.links.new(a.outputs['Color'], mx.inputs['A']); nt.links.new(b.outputs['Color'], mx.inputs['B'])
    nt.links.new(mx.outputs['Result'], bsdf.inputs['Base Color'])
    return m


def emit_mat(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*rgb, 1)
    o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0])
    return m, e


def split_long(P, A, maxe):
    """Bisect the longest edge of every triangle until none is longer than maxe. P: (n*3,3) corners, A: list of (n*3,k)
    corner attributes that are interpolated alongside."""
    P = P.reshape(-1, 3, 3); A = [a.reshape(len(P), 3, -1) for a in A]
    done_P, done_A = [], [[] for _ in A]
    while len(P):
        e = np.stack([np.linalg.norm(P[:, 1] - P[:, 0], axis=1), np.linalg.norm(P[:, 2] - P[:, 1], axis=1), np.linalg.norm(P[:, 0] - P[:, 2], axis=1)], 1)
        long_ = e.max(1) > maxe
        done_P.append(P[~long_]); [done_A[i].append(a[~long_]) for i, a in enumerate(A)]
        P, e = P[long_], e[long_]; A = [a[long_] for a in A]
        if not len(P): break
        k = e.argmax(1); r = np.arange(len(P))
        def tri(X):
            a, b, c = X[r, k], X[r, (k + 1) % 3], X[r, (k + 2) % 3]; m = (a + b) / 2
            return np.concatenate([np.stack([a, m, c], 1), np.stack([m, b, c], 1)])
        P = tri(P); A = [tri(a) for a in A]
    return np.concatenate(done_P).reshape(-1, 3), [np.concatenate(d).reshape(-1, d[0].shape[-1]) for d in done_A]


# ---------- receivers: the cabin's static flat-shaded and smooth geometry ----------
RP, RC, RC2, RN, RK = [], [], [], [], []
for kind in ('flat', 'smooth'):
    parts = [p for p in H['parts'] if p['kind'] == kind]
    P = np.concatenate([arr(p['pos']) for p in parts]).reshape(-1, 3)
    C = np.concatenate([arr(p['col']) for p in parts]).reshape(-1, 3)
    C2 = np.concatenate([arr(p['col2']) for p in parts]).reshape(-1, 3)
    if kind == 'smooth': N = np.concatenate([arr(p['nrm']) for p in parts]).reshape(-1, 3)
    else:
        T = P.reshape(-1, 3, 3); fn = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
        fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12); N = np.repeat(fn, 3, 0)
    n0 = len(P) // 3
    P, (C, C2, N) = split_long(P, [C, C2, N], MAXEDGE[kind])
    log(kind, n0, '->', len(P) // 3, 'tris')
    RP.append(P); RC.append(C); RC2.append(C2); RN.append(N); RK.append(np.full(len(P), kind == 'smooth', bool))
RP, RC, RC2, RN, RK = map(np.concatenate, (RP, RC, RC2, RN, RK))
recv = mesh_obj('recv', to_bl(RP), np.arange(len(RP)).reshape(-1, 3))
add_col(recv, 'Col', RC); add_col(recv, 'Col2', RC2)
recv.data.materials.append(diffuse_mat('recvM'))
log('receivers', len(RP) // 3, 'tris')

# ---------- occluders: things that are not baked but cast shadows (the clock, the cat, the rocking horse ...) ----------
op = [p for p in H['parts'] if p['kind'] == 'occ']
if op:
    P = np.concatenate([arr(p['pos']) for p in op]).reshape(-1, 3)
    occ = mesh_obj('occ', to_bl(P), np.arange(len(P)).reshape(-1, 3))
    add_col(occ, 'Col', np.concatenate([arr(p['col']) for p in op]).reshape(-1, 3)); add_col(occ, 'Col2', np.concatenate([arr(p['col2']) for p in op]).reshape(-1, 3))
    occ.data.materials.append(diffuse_mat('occM'))
# the snowy land outside: casts the mountains' shadow at sunrise and sunset and throws snow light in at the windows
tp = [p for p in H['parts'] if p['kind'] == 'terrain'][0]
P = arr(tp['pos']).reshape(-1, 3)
terrain = mesh_obj('terrain', to_bl(P), np.arange(len(P)).reshape(-1, 3))
terrain.data.materials.append(diffuse_mat('terrM', rgb=(0.75, 0.76, 0.8)))
log('occluders and terrain')

# ---------- light sources ----------
GROUPS = {'steady': [], 'fire': []}          # (object or emission node, strength)
for i, p in enumerate(q for q in H['parts'] if q['kind'] == 'glow'):
    P = arr(p['pos']).reshape(-1, 3)
    ob = mesh_obj(f'glow{i}', to_bl(P), np.arange(len(P)).reshape(-1, 3))
    m, e = emit_mat(f'glowM{i}', [1, 1, 1]); ob.data.materials.append(m)
    c = np.array(p['col']); s = float(c.max()); e.inputs['Color'].default_value = (*(c / max(s, 1e-6)), 1)
    GROUPS['fire' if p['fire'] else 'steady'].append((e, s))


def point(name, pos, color, energy, soft):
    ld = bpy.data.lights.new(name, 'POINT'); ld.energy = energy; ld.color = color[:3]; ld.shadow_soft_size = soft
    ob = bpy.data.objects.new(name, ld); ob.location = Vector((pos[0], -pos[2], pos[1])); sc.collection.objects.link(ob)
    return ob


# three.js lights fall off as d^-decay up to `distance`; Cycles is physical (d^-2): each lamp matches the page's
# brightness at a third of its range
for L in H['lamps']:
    d0 = L['dist'] / 3
    ob = point('lamp', L['pos'], L['color'], 4 * math.pi * L['I'] * d0 ** (2 - L['decay']), L['soft'])
    GROUPS['fire' if L['fire'] else 'steady'].append((ob, None))
b = H['bulbs']; BP = arr(b['pos']).reshape(-1, 3); BC = arr(b['col']).reshape(-1, 3)
eb = 4 * math.pi * H['fillI'] * BULBK / b['count']
for p, c in zip(BP, BC):
    s = c.max(); ob = point('bulb', p, c / max(s, 1e-6), eb * s / BC.max(1).mean(), 0.25)
    GROUPS['steady'].append((ob, None))
sund = bpy.data.lights.new('sun', 'SUN'); sund.energy = 1.0; sund.angle = math.radians(1.6)
sun = bpy.data.objects.new('sun', sund); sc.collection.objects.link(sun)
log('lamps', len(H['lamps']), 'bulbs', b['count'], 'glows', sum(1 for g in GROUPS.values() for x in g if x[1] is not None))

# ---------- calibration: a small plane far above everything, lit by a known lamp, then by the open sky ----------
test = mesh_obj('test', np.array([[-0.1, -0.1, 20000], [0.1, -0.1, 20000], [0.1, 0.1, 20000], [-0.1, 0.1, 20000]]), np.array([[0, 1, 2], [0, 2, 3]]))
test.data.materials.append(diffuse_mat('testM', rgb=(1, 1, 1)))
tl = point('testlamp', (0, 20001, 0), (1, 1, 1), 4 * math.pi, 0.01)


def setup(mode, key=None):
    """mode: 'sun' (one key), 'sky' (white sky only), 'steady' / 'fire' (that group only), 'testlamp', 'testsky'."""
    bg.inputs['Color'].default_value = (1, 1, 1, 1); bg.inputs['Strength'].default_value = 1.0 if mode in ('sky', 'testsky') else 0.0
    sun.hide_render = mode != 'sun'
    if mode == 'sun': sun.rotation_euler = Vector((0, 0, 1)).rotation_difference(sun_dir(KEY_P[key])).to_euler()
    tl.hide_render = mode != 'testlamp'
    for g, items in GROUPS.items():
        for x, s in items:
            if s is None: x.hide_render = mode != g
            else: x.inputs['Strength'].default_value = s if mode == g else 0.0
    for v in ALB: v.outputs[0].default_value = 1.0 if mode in ('steady', 'fire') else 0.0
    sc.cycles.samples = SPP['test' if mode.startswith('test') else 'sun' if mode == 'sun' else 'sky' if mode == 'sky' else 'night']


def select_only(ob):
    for o in sc.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob


def bake(ob, mode, key=None):
    setup(mode, key)
    ca = ob.data.color_attributes.get('Bake') or ob.data.color_attributes.new('Bake', 'FLOAT_COLOR', 'CORNER')
    ob.data.color_attributes.active_color = ca
    select_only(ob); sc.render.bake.target = 'VERTEX_COLORS'
    # the SHADOW bake type came back as 1 everywhere (no occlusion), so the sun is baked as direct diffuse light and
    # divided by the cosine below
    sc.render.bake.use_pass_color = False
    if mode == 'sun':
        sc.render.bake.use_pass_direct = True; sc.render.bake.use_pass_indirect = False
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT'})
    else:
        sc.render.bake.use_pass_direct = True; sc.render.bake.use_pass_indirect = True
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    c = np.empty(len(ob.data.loops) * 4, np.float32); ca.data.foreach_get('color', c)
    log('baked', mode, '' if key is None else key)
    return c.reshape(-1, 4)[:, :3].copy()


lamp_ref = bake(test, 'testlamp').mean()       # what a white face 1 unit under a lamp of intensity 1 bakes to
sky_ref = bake(test, 'testsky').mean()         # an open field under a white sky of strength 1
NK = (1 / math.pi) / lamp_ref                  # three.js: diffuse * I / (pi d^decay)
log('calibration: lamp', lamp_ref, 'sky', sky_ref, '-> night scale', NK)

sky = bake(recv, 'sky')[:, 0] / sky_ref
steady = bake(recv, 'steady') * NK
fire = bake(recv, 'fire') * NK
RNB = to_bl(RN / np.maximum(np.linalg.norm(RN, axis=1, keepdims=True), 1e-9))
suns = []
for k in range(NKEYS):
    cosl = RNB @ np.array(sun_dir(KEY_P[k]))       # a sun of strength 1 bakes to cos / pi where it is not shadowed
    v = bake(recv, 'sun', k)[:, 0] / lamp_ref     # lamp_ref: what an irradiance of 1 bakes to
    suns.append(np.where(cosl > 0.04, np.clip(v / np.maximum(cosl, 0.04), 0, 1), 0.0))

np.save(OUT + 'sh_pos.npy', RP.astype(np.float32)); np.save(OUT + 'sh_nrm.npy', RN.astype(np.float32))
np.save(OUT + 'sh_col.npy', RC.astype(np.float32)); np.save(OUT + 'sh_col2.npy', RC2.astype(np.float32)); np.save(OUT + 'sh_smooth.npy', RK)
np.save(OUT + 'sh_sky.npy', sky.astype(np.float32)); np.save(OUT + 'sh_steady.npy', steady.astype(np.float32)); np.save(OUT + 'sh_fire.npy', fire.astype(np.float32))
np.save(OUT + 'sh_sun.npy', np.stack(suns, -1).astype(np.float32))
log('saved')
