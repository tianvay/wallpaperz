"""Packs the raw Blender bake (bake_manor.py) into wallpapers/3d/mocha-manor-baked/bake/.

  static.bin, roads.bin  gzip-compressed: u32 header length, JSON header, then per vertex position f32x3, normal i8x3 and
                         the surface texture (the page's MATID) i8,
                         day and night colour u8x4 (sRGB), bL u8x4 (steady light rgb as x/(1+x), sqrt of the sky
                         visibility), bG u8x4 (windows and lanterns rgb), bF u8x4 (jack-o'-lantern rgb, crypt light as
                         a multiple of the teal lamp colour), then u32 indices
  terrain.bin            gzip-compressed: u32 header length, JSON { count }, u32 terrain vertex indices, bL, bG, bF u8x4
Corners that share position, normal and colours are welded and their light averaged.
The sky visibility is made relative to an open field: for each way a face can point (by the up component of its
normal) the brightest corners count as fully open. three.js's hemisphere light already shades by direction.
Run with system Python:  python -I tools/bake/pack_manor.py
"""
import gzip, json, pathlib, struct
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / 'tools' / '_out' / 'bake'
DST = ROOT / 'wallpapers' / '3d' / 'mocha-manor-baked' / 'bake'
DST.mkdir(exist_ok=True)
L = lambda n: np.load(SRC / f'{n}.npy')
u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
enc = lambda x: np.maximum(x, 0) / (1 + np.maximum(x, 0))
srgb = lambda c: u8(np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 0), 1 / 2.4) - 0.055))
TEAL = 0.7605                                   # the largest channel of the crypt lamp's colour (P.teal, linear)

P, N, C, C2, K, MT = L('mn_pos'), L('mn_nrm'), L('mn_col'), L('mn_col2'), L('mn_kind'), L('mn_mat')
TN = L('mnt_nrm'); TI = L('mnt_idx')
ch = {k: (L('mn_' + k), L('mnt_' + k)) for k in ('sky', 'steady', 'glow', 'fire', 'crypt')}

# ---------- sky relative to an open field, by the direction a face points ----------
ny = np.concatenate([N[:, 1] / np.maximum(np.linalg.norm(N, axis=1), 1e-9), TN[:, 1] / np.maximum(np.linalg.norm(TN, axis=1), 1e-9)])
sky = np.concatenate(ch['sky'])
EDGES = np.linspace(-1, 1, 21); b = np.clip(np.digitize(ny, EDGES) - 1, 0, 19)
ref = np.array([np.percentile(sky[b == i], 97) if (b == i).sum() > 200 else np.nan for i in range(20)])
mid = (EDGES[:-1] + EDGES[1:]) / 2; ok = ~np.isnan(ref)
ref = np.interp(mid, mid[ok], ref[ok])
skyn = np.clip(sky / np.maximum(ref[b], 1e-6), 0, 1)
print('open-field sky by facing (down .. up):', ref.round(3))
SKY, TSKY = skyn[:len(P)], skyn[len(P):]


def lights(i, sky_):
    st, gl, fi, cr = (ch[k][i] for k in ('steady', 'glow', 'fire', 'crypt'))
    bl = np.concatenate([u8(enc(st)), u8(np.sqrt(sky_))[:, None]], 1)
    bg = np.concatenate([u8(enc(gl)), np.zeros((len(gl), 1), np.uint8)], 1)
    bf = np.concatenate([u8(enc(fi)), u8(enc(cr.max(1) / TEAL))[:, None]], 1)
    return bl, bg, bf


BL, BG, BF = lights(0, SKY)
N8 = np.clip(np.round(N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9) * 127), -127, 127).astype(np.int8)

for name, sel in (('static', K == 'recv'), ('roads', K == 'road')):
    p, n8, c1, c2, mt = P[sel], N8[sel], srgb(C[sel]), srgb(C2[sel]), MT[sel].astype(np.int8)
    key = np.concatenate([np.round(p * 100).astype(np.int64), n8.astype(np.int64), c1.astype(np.int64), c2.astype(np.int64), mt[:, None].astype(np.int64)], 1)
    uniq, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel()
    cnt = np.bincount(inv).astype(np.float64)
    avg = lambda a: u8(np.stack([np.bincount(inv, a[:, j] / 255.0) for j in range(a.shape[1])], 1) / cnt[:, None])
    nv = len(uniq)
    first = np.zeros(nv, np.int64); first[inv[::-1]] = np.arange(len(inv))[::-1]
    pad = lambda a, v: np.concatenate([a, np.full((len(a), 1), v, a.dtype)], 1)
    pos = p[first].astype(np.float32)
    blob_parts = (pos, np.concatenate([n8[first], mt[first][:, None]], 1), pad(c1[first], 255), pad(c2[first], 255), avg(BL[sel]), avg(BG[sel]), avg(BF[sel]), inv.astype(np.uint32))
    head = json.dumps({'vertices': nv, 'indices': len(inv)}).encode(); head += b' ' * (-len(head) % 4)
    blob = struct.pack('<I', len(head)) + head + b''.join(np.ascontiguousarray(a).tobytes() for a in blob_parts)
    (DST / f'{name}.bin').write_bytes(gzip.compress(blob, 9))
    print(f'{name}: corners {len(p)} -> vertices {nv}, raw {len(blob) / 1e6:.1f} MB, gz {(DST / f"{name}.bin").stat().st_size / 1e6:.1f} MB')

tl, tg, tf = lights(1, TSKY)
head = json.dumps({'count': len(TI)}).encode(); head += b' ' * (-len(head) % 4)
blob = struct.pack('<I', len(head)) + head + TI.astype(np.uint32).tobytes() + tl.tobytes() + tg.tobytes() + tf.tobytes()
(DST / 'terrain.bin').write_bytes(gzip.compress(blob, 9))
print(f'terrain: {len(TI)} vertices, gz {(DST / "terrain.bin").stat().st_size / 1e6:.2f} MB')

print('sky (relative) p5/50/95: estate', np.percentile(SKY, [5, 50, 95]).round(3), ' terrain', np.percentile(TSKY, [5, 50, 95]).round(3))
for k in ('steady', 'glow', 'fire', 'crypt'):
    print(k, 'p50/p90/p99', np.percentile(ch[k][0].max(1), [50, 90, 99]).round(4), ' terrain', np.percentile(ch[k][1].max(1), [50, 90, 99]).round(4))
