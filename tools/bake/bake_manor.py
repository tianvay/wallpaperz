"""Bakes light for Hollow Manor with Cycles.

Run headless:  blender -b --factory-startup --python tools/bake/bake_manor.py -- [--quick]
Reads  tools/_out/bake/manor_scene.bin   (written by the wallpaper's ?export=1 mode via serve.py)
Writes tools/_out/bake/mn_*.npy           (packed into the wallpaper by pack_manor.py)

The estate is outdoors and lies in fog by day, so most of its daylight is sky light: the bake gives every corner of the
static estate, the drive and the terrain round the estate (the receivers) as plain light factors
  sky     sky visibility with bounce light (an open field = the brightest corners facing the same way, see pack_manor.py)
  steady  the porch lamp, with shadows and bounce
  glow    the lit windows and the lanterns along the drive, as area lights
  fire    the jack-o'-lantern by the steps (the page modulates its flicker)
  crypt   the teal light at the crypt door
The sun and the moon are not baked: the page keeps them live with shadow maps. The trees only cast shadows.
Night values are calibrated so that the page can add diffuseColor * value, like three.js's own point lights would.
"""
import bpy, json, math, struct, sys, time
import numpy as np
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
QUICK = '--quick' in ARGS
ROOT = __file__.replace('\\', '/').rsplit('/tools/', 1)[0]
OUT = ROOT + '/tools/_out/bake/'
MAXEDGE = {'recv': 2.5, 'road': 3.0}
REGION = (-270, 270, -260, 300)              # terrain round the estate that receives the bake (x0, x1, z0, z1)
SPP = dict(sky=96, night=128, test=256) if QUICK else dict(sky=768, night=1024, test=1024)
T0 = time.time()
log = lambda *a: print(f'[{time.time() - T0:7.1f}s]', *a, flush=True)

raw = open(OUT + 'manor_scene.bin', 'rb').read()
hl = struct.unpack('<I', raw[:4])[0]
H = json.loads(raw[8:8 + hl]); F = np.frombuffer(raw, dtype='<f4', offset=8 + hl)
arr = lambda r: F[r[0]:r[0] + r[1]].astype(np.float64)
to_bl = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)       # three (x,y,z) -> blender (x,-z,y)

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


def mesh_obj(name, verts, faces, smooth=False):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.astype(np.float32).ravel())
    nf = len(faces)
    me.loops.add(nf * 3); me.loops.foreach_set('vertex_index', faces.astype(np.int32).ravel())
    me.polygons.add(nf); me.polygons.foreach_set('loop_start', np.arange(0, nf * 3, 3, dtype=np.int32))
    me.polygons.foreach_set('loop_total', np.full(nf, 3, np.int32))
    if smooth: me.polygons.foreach_set('use_smooth', np.ones(nf, bool))
    me.update()
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    return ob


def add_col(ob, name, cols):
    ca = ob.data.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
    ca.data.foreach_set('color', np.concatenate([cols, np.ones((len(cols), 1))], 1).astype(np.float32).ravel())


ALB = []          # value nodes that switch the albedo between the day colour (0) and the night colour (1)
def diffuse_mat(name, rgb=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 1.0
    if rgb is not None:
        bsdf.inputs['Base Color'].default_value = (*rgb, 1); return m
    a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'Col'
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


def face_normals(P):
    T = P.reshape(-1, 3, 3); fn = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    return fn / np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)


# ---------- receivers: the static estate and the drive (flat-shaded, split), the terrain round the estate ----------
RP, RC, RC2, RN, RK, RM = [], [], [], [], [], []
for kind in ('recv', 'road'):
    p = [q for q in H['parts'] if q['kind'] == kind][0]
    P, C, C2, M = arr(p['pos']).reshape(-1, 3), arr(p['col']).reshape(-1, 3), arr(p['col2']).reshape(-1, 3), arr(p['mat']).reshape(-1, 1)
    if kind == 'road':        # the drive is drawn double-sided: turn every triangle to face up
        down = face_normals(P)[:, 1] < 0
        for X in (P, C, C2, M):
            T = X.reshape(len(X) // 3, 3, -1); T[down] = T[down][:, [0, 2, 1]]
    n0 = len(P) // 3
    P, (C, C2, M) = split_long(P, [C, C2, M], MAXEDGE[kind])
    N = np.repeat(face_normals(P), 3, 0)
    log(kind, n0, '->', len(P) // 3, 'tris')
    RP.append(P); RC.append(C); RC2.append(C2); RN.append(N); RK.append(np.full(len(P), kind, '<U4')); RM.append(M[:, 0])
RP, RC, RC2, RN, RK, RM = map(np.concatenate, (RP, RC, RC2, RN, RK, RM))
recv = mesh_obj('recv', to_bl(RP), np.arange(len(RP)).reshape(-1, 3))
add_col(recv, 'Col', RC); add_col(recv, 'Col2', RC2)
recv.data.materials.append(diffuse_mat('recvM'))

tp = [q for q in H['parts'] if q['kind'] == 'terrain'][0]
TP, TI = arr(tp['pos']).reshape(-1, 3), arr(tp['idx']).astype(np.int64).reshape(-1, 3)
TC, TC2 = arr(tp['col']).reshape(-1, 3), arr(tp['col2']).reshape(-1, 3)
x0, x1, z0, z1 = REGION
inr = (TP[:, 0] >= x0) & (TP[:, 0] <= x1) & (TP[:, 2] >= z0) & (TP[:, 2] <= z1)
tin = inr[TI].all(1)
near = (np.hypot(TP[:, 0], TP[:, 2]) < 2600)[TI].all(1) & ~tin
TV = np.unique(TI[tin])                                    # terrain vertices that receive the bake
remap = np.full(len(TP), -1, np.int64); remap[TV] = np.arange(len(TV))
terr = mesh_obj('terrRecv', to_bl(TP[TV]), remap[TI[tin]], smooth=True)
add_col(terr, 'Col', TC[TV]); add_col(terr, 'Col2', TC2[TV])
terr.data.materials.append(diffuse_mat('terrM'))
used = np.unique(TI[near]); rm2 = np.full(len(TP), -1, np.int64); rm2[used] = np.arange(len(used))
tocc = mesh_obj('terrOcc', to_bl(TP[used]), rm2[TI[near]], smooth=True)
add_col(tocc, 'Col', TC[used]); add_col(tocc, 'Col2', TC2[used])
tocc.data.materials.append(diffuse_mat('terrOccM'))
log('receivers', len(RP) // 3, 'tris; terrain', len(TV), 'vertices,', int(tin.sum()), 'tris; terrain occluder', int(near.sum()), 'tris')

# ---------- occluders: the trees and everything else that is not baked ----------
op = [q for q in H['parts'] if q['kind'] == 'occ']
P = np.concatenate([arr(q['pos']) for q in op]).reshape(-1, 3)
occ = mesh_obj('occ', to_bl(P), np.arange(len(P)).reshape(-1, 3))
add_col(occ, 'Col', np.concatenate([arr(q['col']) for q in op]).reshape(-1, 3)); add_col(occ, 'Col2', np.concatenate([arr(q['col2']) for q in op]).reshape(-1, 3))
occ.data.materials.append(diffuse_mat('occM'))
log('occluders', len(P) // 3, 'tris')

# ---------- light sources ----------
GROUPS = {'steady': [], 'glow': [], 'fire': [], 'crypt': []}          # (object or emission node, strength)
for i, q in enumerate(q for q in H['parts'] if q['kind'] == 'glow'):
    P = arr(q['pos']).reshape(-1, 3)
    ob = mesh_obj(f'glow{i}', to_bl(P), np.arange(len(P)).reshape(-1, 3))
    m, e = emit_mat(f'glowM{i}', [1, 1, 1]); ob.data.materials.append(m)
    c = np.array(q['col']); s = float(c.max()); e.inputs['Color'].default_value = (*(c / max(s, 1e-6)), 1)
    GROUPS['glow'].append((e, s))


def point(name, pos, color, energy, soft):
    ld = bpy.data.lights.new(name, 'POINT'); ld.energy = energy; ld.color = color[:3]; ld.shadow_soft_size = soft
    ob = bpy.data.objects.new(name, ld); ob.location = Vector((pos[0], -pos[2], pos[1])); sc.collection.objects.link(ob)
    return ob


# three.js lights fall off as d^-decay up to `distance`; Cycles is physical (d^-2): each lamp matches the page's
# brightness at a third of its range
for L in H['lamps']:
    d0 = L['dist'] / 3
    ob = point('lamp', L['pos'], L['color'], 4 * math.pi * L['I'] * d0 ** (2 - L['decay']), L['soft'])
    GROUPS[L['group']].append((ob, None))
log('lamps', len(H['lamps']), 'glows', len(GROUPS['glow']))

# ---------- calibration: a small plane far above everything, lit by a known lamp, then by the open sky ----------
test = mesh_obj('test', np.array([[-0.1, -0.1, 20000], [0.1, -0.1, 20000], [0.1, 0.1, 20000], [-0.1, 0.1, 20000]]), np.array([[0, 1, 2], [0, 2, 3]]))
test.data.materials.append(diffuse_mat('testM', rgb=(1, 1, 1)))
tl = point('testlamp', (0, 20001, 0), (1, 1, 1), 4 * math.pi, 0.01)


def setup(mode):
    """mode: 'sky' (white sky only), a light group (that group only), 'testlamp', 'testsky'."""
    bg.inputs['Color'].default_value = (1, 1, 1, 1); bg.inputs['Strength'].default_value = 1.0 if mode in ('sky', 'testsky') else 0.0
    tl.hide_render = mode != 'testlamp'
    for g, items in GROUPS.items():
        for x, s in items:
            if s is None: x.hide_render = mode != g
            else: x.inputs['Strength'].default_value = s if mode == g else 0.0
    for v in ALB: v.outputs[0].default_value = 1.0 if mode in GROUPS else 0.0
    sc.cycles.samples = SPP['test' if mode.startswith('test') else 'sky' if mode == 'sky' else 'night']


def select_only(ob):
    for o in sc.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob


def bake(ob, mode):
    setup(mode)
    ca = ob.data.color_attributes.get('Bake') or ob.data.color_attributes.new('Bake', 'FLOAT_COLOR', 'CORNER')
    ob.data.color_attributes.active_color = ca
    select_only(ob); sc.render.bake.target = 'VERTEX_COLORS'
    sc.render.bake.use_pass_color = False; sc.render.bake.use_pass_direct = True; sc.render.bake.use_pass_indirect = True
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    c = np.empty(len(ob.data.loops) * 4, np.float32); ca.data.foreach_get('color', c)
    log('baked', ob.name, mode)
    return c.reshape(-1, 4)[:, :3].copy()


def per_vertex(ob, c):
    """Corner values of an indexed mesh averaged per vertex."""
    vi = np.empty(len(ob.data.loops), np.int32); ob.data.loops.foreach_get('vertex_index', vi)
    cnt = np.maximum(np.bincount(vi, minlength=len(ob.data.vertices)), 1)
    return np.stack([np.bincount(vi, c[:, k], len(ob.data.vertices)) for k in range(c.shape[1])], 1) / cnt[:, None]


lamp_ref = bake(test, 'testlamp').mean()       # what a white face 1 unit under a lamp of intensity 1 bakes to
sky_ref = bake(test, 'testsky').mean()         # an open field under a white sky of strength 1
NK = (1 / math.pi) / lamp_ref                  # three.js: diffuse * I / (pi d^decay)
log('calibration: lamp', lamp_ref, 'sky', sky_ref, '-> night scale', NK)

for ob, pre in ((recv, 'mn_'), (terr, 'mnt_')):
    res = {}
    for mode in ('sky', 'steady', 'glow', 'fire', 'crypt'):
        c = bake(ob, mode)
        if ob is terr: c = per_vertex(ob, c)
        res[mode] = c[:, 0] / sky_ref if mode == 'sky' else c * NK
    for k, v in res.items(): np.save(OUT + pre + k + '.npy', v.astype(np.float32))

np.save(OUT + 'mn_pos.npy', RP.astype(np.float32)); np.save(OUT + 'mn_nrm.npy', RN.astype(np.float32))
np.save(OUT + 'mn_col.npy', RC.astype(np.float32)); np.save(OUT + 'mn_col2.npy', RC2.astype(np.float32)); np.save(OUT + 'mn_kind.npy', RK)
np.save(OUT + 'mn_mat.npy', np.round(RM).astype(np.int8))        # the surface texture of each corner (the page's MATID)
np.save(OUT + 'mnt_idx.npy', TV.astype(np.uint32))
vn = np.empty(len(terr.data.vertices) * 3, np.float32); terr.data.vertices.foreach_get('normal', vn)
np.save(OUT + 'mnt_nrm.npy', vn.reshape(-1, 3)[:, [0, 2, 1]] * np.array([1, 1, -1], np.float32))   # blender -> three
log('saved')
