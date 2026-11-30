"""Bakes light for Mocha Odyssey Baked with Cycles.

Run headless:  blender -b --factory-startup --python tools/bake/bake_odyssey.py -- [--res 2048] [--quick]
Reads  tools/_out/bake/odyssey_scene.bin   (written by the wallpaper's ?export=1 mode via serve.py)
Writes tools/_out/bake/raw_*.npy           (packed into the wallpaper by pack_odyssey.py)

What is baked, all as plain light factors that the page multiplies into its own day/night colours:
  sun   16 sun positions along the day (the page's setTimeOfDay path): 1 = sunlit, 0 = in shadow, soft-edged
  sky   how much of the sky a point sees, with bounce light (replaces flat hemisphere light: dark valleys, forest floor)
  night indirect light from lamp posts, windows and fires (warm pools on the ground and on walls)
for three receivers: the terrain (top-down texture), the static buildings (per vertex after splitting big
triangles) and the pines (one value per tree, by ray casting).
"""
import bpy, bmesh, json, math, struct, sys, time
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
RES = int(ARGS[ARGS.index('--res') + 1]) if '--res' in ARGS else 2048
QUICK = '--quick' in ARGS
TREES_ONLY = '--trees' in ARGS          # only redo the per-tree ray casting (the other raw files stay)
ROOT = __file__.replace('\\', '/').rsplit('/tools/', 1)[0]
OUT = ROOT + '/tools/_out/bake/'
NKEYS, HALF = 16, 1900.0
SPP = dict(sun=16, sky=64, night=128) if QUICK else dict(sun=48, sky=256, night=512)
MAXEDGE = 2.5                     # building triangles are split until no edge is longer than this (metres)
T0 = time.time()
log = lambda *a: print(f'[{time.time() - T0:7.1f}s]', *a, flush=True)


def sun_dir(p):
    """The page's setTimeOfDay(p) sun direction, in Blender axes (x, -z, y)."""
    e = 0.82 * math.sin(2 * math.pi * (p - 0.25)); az = 2 * math.pi * p + 2.3; c = math.sqrt(1 - e * e)
    x, y, z = math.cos(az) * c, e, math.sin(az) * c
    return Vector((x, -z, y))


KEY_P = [0.25 + (k + 0.5) / NKEYS * 0.5 for k in range(NKEYS)]   # keys evenly spread over the daylight half

# ---------- load the exported scene (three.js axes: y up) ----------
raw = open(OUT + 'odyssey_scene.bin', 'rb').read()
hl = struct.unpack('<I', raw[:4])[0]
H = json.loads(raw[8:8 + hl]); F = np.frombuffer(raw, dtype='<f4', offset=8 + hl)
arr = lambda r: F[r[0]:r[0] + r[1]]
to_bl = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)       # three (x,y,z) -> blender (x,-z,y)

# ---------- scene setup ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'OPTIX'; prefs.get_devices()
for d in prefs.devices: d.use = d.type == 'OPTIX'
sc.cycles.device = 'GPU'
sc.cycles.max_bounces = 3; sc.cycles.diffuse_bounces = 3; sc.cycles.glossy_bounces = 0; sc.cycles.transmission_bounces = 0
sc.world = bpy.data.worlds.new('W'); sc.world.use_nodes = True
bg = sc.world.node_tree.nodes['Background']


def mesh_obj(name, verts, faces, cols=None):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.astype(np.float32).ravel())
    nf = len(faces)
    me.loops.add(nf * 3); me.loops.foreach_set('vertex_index', faces.astype(np.int32).ravel())
    me.polygons.add(nf); me.polygons.foreach_set('loop_start', np.arange(0, nf * 3, 3, dtype=np.int32))
    me.polygons.foreach_set('loop_total', np.full(nf, 3, np.int32))
    me.update(); me.validate()
    if cols is not None:
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        c4 = np.concatenate([cols, np.ones((len(cols), 1))], 1).astype(np.float32)
        ca.data.foreach_set('color', c4.ravel())
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    return ob


def diffuse_mat(name, vcol=True, rgb=(0.05, 0.05, 0.06)):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 1.0
    if vcol:
        a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'Col'
        nt.links.new(a.outputs['Color'], bsdf.inputs['Base Color'])
    else:
        bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    return m


def emit_mat(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*rgb, 1)
    o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0])
    return m, e


# terrain: the bake surface is the land, or the water surface where the land dips below it (shadows on the lake)
tp = arr(H['terrain']['pos']).reshape(-1, 3).copy()
tp[:, 1] = np.maximum(tp[:, 1], 0.0)
tidx = arr(H['terrain']['index']).astype(np.int64).reshape(-1, 3)
terrain = mesh_obj('terrain', to_bl(tp), tidx)
uvl = terrain.data.uv_layers.new(name='UV')
lv = tidx.ravel()
uv = np.stack([(tp[lv, 0] + HALF) / (2 * HALF), (tp[lv, 2] + HALF) / (2 * HALF)], 1)
uvl.data.foreach_set('uv', uv.astype(np.float32).ravel())
tmat = diffuse_mat('terrainM', vcol=False, rgb=(0.035, 0.04, 0.045))
terrain.data.materials.append(tmat)
log('terrain', len(tidx), 'tris')

# static buildings: split long edges so a vertex every couple of metres can carry its own light value
def split_long(P, C, maxe):
    P = P.reshape(-1, 3, 3); C = C.reshape(-1, 3, 3)
    done_P, done_C = [], []
    while len(P):
        e = np.stack([np.linalg.norm(P[:, 1] - P[:, 0], axis=1), np.linalg.norm(P[:, 2] - P[:, 1], axis=1), np.linalg.norm(P[:, 0] - P[:, 2], axis=1)], 1)
        long_ = e.max(1) > maxe
        done_P.append(P[~long_]); done_C.append(C[~long_])
        P, C, e = P[long_], C[long_], e[long_]
        if not len(P): break
        k = e.argmax(1)                                   # bisect the longest edge: (a,b,c) with edge a-b longest
        r = np.arange(len(P))
        a, b, c = P[r, k], P[r, (k + 1) % 3], P[r, (k + 2) % 3]
        ca, cb, cc = C[r, k], C[r, (k + 1) % 3], C[r, (k + 2) % 3]
        m, cm = (a + b) / 2, (ca + cb) / 2
        P = np.concatenate([np.stack([a, m, c], 1), np.stack([m, b, c], 1)])
        C = np.concatenate([np.stack([ca, cm, cc], 1), np.stack([cm, cb, cc], 1)])
    return np.concatenate(done_P).reshape(-1, 3), np.concatenate(done_C).reshape(-1, 3)

sp = [p for p in H['parts'] if p['kind'] == 'solid']
SP = np.concatenate([arr(p['pos']) for p in sp]).reshape(-1, 3)
SC = np.concatenate([arr(p['col']) for p in sp]).reshape(-1, 3)
SP, SC = split_long(SP, SC, MAXEDGE)
solids = mesh_obj('solids', to_bl(SP), np.arange(len(SP)).reshape(-1, 3), SC)
solids.data.materials.append(diffuse_mat('solidM'))
log('solids', len(SP) // 3, 'tris after splitting')

# pines: one mesh with every instance (three.js instance matrices are column-major)
tr = H['trees']; n = tr['count']
gp = arr(tr['pos']).reshape(-1, 3)
M = arr(tr['mats']).reshape(n, 4, 4).transpose(0, 2, 1)
TP = (np.einsum('nij,vj->nvi', M[:, :3, :3], gp) + M[:, None, :3, 3]).reshape(-1, 3)
trees = mesh_obj('trees', to_bl(TP), np.arange(len(TP)).reshape(-1, 3))
trees.data.materials.append(diffuse_mat('treeM', vcol=False, rgb=(0.03, 0.04, 0.04)))
log('trees', n, 'instances,', len(TP) // 3, 'tris')

# emitters (night only): window panes, fires, lanterns, at the brightness the page gives them at night
EMIT = {'win': (2.2, None), 'dim': (1.2, None), 'fire': (2.2, None), 'emit': (2.0, None), 'shaft': (1.8, None)}
emit_nodes = []
for kind, (gain, _) in EMIT.items():
    parts = [p for p in H['parts'] if p['kind'] == kind]
    if not parts: continue
    PP = np.concatenate([arr(p['pos']) for p in parts]).reshape(-1, 3)
    CC = np.concatenate([arr(p['col']) for p in parts]).reshape(-1, 3)
    rgb = tuple(float(v) for v in CC.mean(0) / max(CC.mean(0).max(), 1e-6))
    if kind == 'win': rgb = (0.95, 0.80, 0.55)
    if kind == 'shaft': rgb = (1.0, 0.62, 0.32)                          # the lamp-lit mine shaft behind the entrance
    ob = mesh_obj('emit_' + kind, to_bl(PP), np.arange(len(PP)).reshape(-1, 3))
    m, e = emit_mat('emitM_' + kind, rgb); ob.data.materials.append(m)
    emit_nodes.append((e, gain))

# lamps: three.js point lights fall off as d^-decay up to `distance`; Cycles is physical (d^-2), so each lamp
# is scaled to match the page's brightness at a third of its range
lamps = []
for L in H['lights']:
    ld = bpy.data.lights.new('lamp', 'POINT')
    d0 = L['dist'] / 3 if L['dist'] else 20
    ld.energy = 4 * math.pi * L['I'] * d0 ** (2 - L['decay']); ld.color = L['color'][:3]; ld.shadow_soft_size = 0.4
    ob = bpy.data.objects.new('lamp', ld); ob.location = Vector((L['pos'][0], -L['pos'][2], L['pos'][1]))
    sc.collection.objects.link(ob); lamps.append(ob)
sund = bpy.data.lights.new('sun', 'SUN'); sund.energy = 1.0; sund.angle = math.radians(2.2)
sun = bpy.data.objects.new('sun', sund); sc.collection.objects.link(sun)
log('lamps', len(lamps))


def setup(mode, key=None):
    """mode: 'sun' (one key), 'sky' (white sky only) or 'night' (lamps and emitters only)."""
    bg.inputs['Color'].default_value = (1, 1, 1, 1); bg.inputs['Strength'].default_value = 1.0 if mode == 'sky' else 0.0
    sun.hide_render = mode != 'sun'
    if mode == 'sun':
        sun.rotation_euler = Vector((0, 0, 1)).rotation_difference(sun_dir(KEY_P[key])).to_euler()
    for ob in lamps: ob.hide_render = mode != 'night'
    for e, gain in emit_nodes: e.inputs['Strength'].default_value = gain if mode == 'night' else 0.0
    sc.cycles.samples = SPP[mode]


def bake(mode, target):
    sc.render.bake.target = target
    sc.render.bake.margin = 4
    if mode == 'sun': bpy.ops.object.bake(type='SHADOW')
    else:
        sc.render.bake.use_pass_direct = True; sc.render.bake.use_pass_indirect = True; sc.render.bake.use_pass_color = False
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})


def select_only(ob):
    for o in sc.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob


# terrain bake target
img = bpy.data.images.new('bakeT', RES, RES, float_buffer=True, alpha=False)
tn = tmat.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = img
tmat.node_tree.nodes.active = tn
# solids bake target
sca = solids.data.color_attributes.new('Bake', 'FLOAT_COLOR', 'CORNER')
solids.data.color_attributes.active_color = sca


def run(mode, key=None):
    setup(mode, key)
    select_only(terrain); bake(mode, 'IMAGE_TEXTURES')
    px = np.empty(RES * RES * 4, np.float32); img.pixels.foreach_get(px)
    t_out = px.reshape(RES, RES, 4)[:, :, :3].copy()
    select_only(solids); bake(mode, 'VERTEX_COLORS')
    c = np.empty(len(solids.data.loops) * 4, np.float32); sca.data.foreach_get('color', c)
    s_out = c.reshape(-1, 4)[:, :3].copy()
    log('baked', mode, '' if key is None else key)
    return t_out, s_out


if not TREES_ONLY:
    sky_t, sky_s = run('sky')
    night_t, night_s = run('night')
    sun_t, sun_s = [], []
    for k in range(NKEYS):
        a, b = run('sun', k); sun_t.append(a[:, :, 0]); sun_s.append(b[:, 0])

# ---------- pines: one sun value per key and one sky value per tree, by ray casting the whole scene ----------
deps = bpy.context.evaluated_depsgraph_get()
def bvh_of(obs):
    V, Fc, off = [], [], 0
    for ob in obs:
        me = ob.data; v = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', v)
        f = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get('vertices', f)
        V.append(v.reshape(-1, 3)); Fc.append(f.reshape(-1, 3) + off); off += len(V[-1])
    V = np.concatenate(V); Fc = np.concatenate(Fc)
    return BVHTree.FromPolygons(V.tolist(), Fc.tolist(), all_triangles=True)

bvh = bvh_of([terrain, solids, trees]); log('bvh built')
base = np.stack([M[:, 0, 3], -M[:, 2, 3], M[:, 1, 3]], 1)         # tree foot, blender axes
hgt = M[:, 1, 1]                                                     # tree height (uniform-ish scale, y column)
rng = np.random.default_rng(7)
SAMPLES = [(0.45, 0.0), (0.65, 0.0), (0.85, 0.0), (0.65, 0.25)]       # crown points: (height fraction, sideways jitter)
tree_sun = np.zeros((n, NKEYS), np.float32)
for k in range(NKEYS):
    d = sun_dir(KEY_P[k])
    dh = Vector((d.x, d.y, 0)).normalized() if abs(d.z) < 0.999 else Vector((1, 0, 0))
    for i in range(n):
        lit = 0
        for hf, jit in SAMPLES:
            o = Vector(base[i]) + Vector((0, 0, hf * hgt[i])) + dh * (0.45 * hgt[i])   # start just outside the crown, sunny side
            if jit: o += Vector((-dh.y, dh.x, 0)) * jit * hgt[i]
            if bvh.ray_cast(o, d, 4000)[0] is None: lit += 1
        tree_sun[i, k] = lit / len(SAMPLES)
log('tree sun done')
dirs = rng.normal(size=(48, 3)); dirs[:, 2] = np.abs(dirs[:, 2]) + 0.05; dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
wts = dirs[:, 2] / dirs[:, 2].sum()                                   # cosine weighting
tree_sky = np.zeros(n, np.float32)
for i in range(n):
    o = Vector(base[i]) + Vector((0, 0, 1.02 * hgt[i] + 0.3)); s = 0.0     # just above the tip
    for d, w in zip(dirs, wts):
        if bvh.ray_cast(o, Vector(d), 600)[0] is None: s += w
    tree_sky[i] = s
log('tree sky done')

np.save(OUT + 'raw_tree_sun.npy', tree_sun); np.save(OUT + 'raw_tree_sky.npy', tree_sky)
if TREES_ONLY: log('saved trees'); sys.exit(0)
np.save(OUT + 'raw_terrain_sky.npy', sky_t); np.save(OUT + 'raw_terrain_night.npy', night_t)
np.save(OUT + 'raw_terrain_sun.npy', np.stack(sun_t, -1))
np.save(OUT + 'raw_solid_pos.npy', SP.astype(np.float32)); np.save(OUT + 'raw_solid_col.npy', SC.astype(np.float32))
np.save(OUT + 'raw_solid_sky.npy', sky_s); np.save(OUT + 'raw_solid_night.npy', night_s)
np.save(OUT + 'raw_solid_sun.npy', np.stack(sun_s, -1))
np.save(OUT + 'raw_tree_sun.npy', tree_sun); np.save(OUT + 'raw_tree_sky.npy', tree_sky)
log('saved')
