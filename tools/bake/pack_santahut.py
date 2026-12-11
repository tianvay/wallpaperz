"""Packs the raw Blender bake (bake_santahut.py) into wallpapers/3d/mocha-santahut-baked/bake/.

  flat.bin, smooth.bin   gzip-compressed: u32 header length, JSON header, then per vertex position f32x3, normal i8x4,
                         day and night colour u8x4 (sRGB), sun u8x16 (1 = sunlit), light u8x4 (steady night light rgb
                         as x/(1+x), sqrt of the sky visibility), fire u8x4 (rgb as x/(1+x)), then u32 indices
Corners that share position, normal and colours are welded and their light averaged.
Run with system Python:  python -I tools/bake/pack_santahut.py
"""
import gzip, json, pathlib, struct
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / 'tools' / '_out' / 'bake'
DST = ROOT / 'wallpapers' / '3d' / 'mocha-santahut-baked' / 'bake'
DST.mkdir(exist_ok=True)
L = lambda n: np.load(SRC / f'sh_{n}.npy')
u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
enc = lambda x: np.maximum(x, 0) / (1 + np.maximum(x, 0))
srgb = lambda c: u8(np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 0), 1 / 2.4) - 0.055))

P, N, C, C2, SM = L('pos'), L('nrm'), L('col'), L('col2'), L('smooth')
SKY, ST, FI, SUN = np.clip(L('sky'), 0, 1), np.maximum(L('steady'), 0), np.maximum(L('fire'), 0), np.clip(L('sun'), 0, 1)
N8 = np.clip(np.round(N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9) * 127), -127, 127).astype(np.int8)

# the room's typical daylight on the floor, for the moving things that are not baked
floor = (N[:, 1] > 0.9) & (P[:, 1] > -0.1) & (P[:, 1] < 0.5) &(P[:, 0] < 48) & (np.abs(P[:, 2]) < 38)
dyn_sky = float(np.percentile(SKY[floor], 85)) if floor.any() else 0.01   # many floor corners lie under furniture

for name, sel in (('flat', ~SM), ('smooth', SM)):
    p, n8, c1, c2 = P[sel], N8[sel], srgb(C[sel]), srgb(C2[sel])
    key = np.concatenate([np.round(p * 100).astype(np.int64), n8.astype(np.int64), c1.astype(np.int64), c2.astype(np.int64)], 1)
    uniq, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel()
    cnt = np.bincount(inv).astype(np.float64)
    avg = lambda a: (np.stack([np.bincount(inv, a[:, j]) for j in range(a.shape[1])], 1) if a.ndim == 2 else np.bincount(inv, a)[:, None]) / cnt[:, None]
    nv = len(uniq)
    first = np.zeros(nv, np.int64); first[inv[::-1]] = np.arange(len(inv))[::-1]
    pad = lambda a, v: np.concatenate([a, np.full((len(a), 1), v, a.dtype)], 1)
    pos = p[first].astype(np.float32)
    nrm = pad(n8[first], 0)
    col, col2 = pad(c1[first], 255), pad(c2[first], 255)
    sun = u8(avg(SUN[sel]))
    light = np.concatenate([u8(enc(avg(ST[sel]))), u8(np.sqrt(avg(SKY[sel])))], 1)
    fire = pad(u8(enc(avg(FI[sel]))), 0)
    idx = inv.astype(np.uint32)
    head = json.dumps({'vertices': nv, 'indices': len(idx), 'dynSky': round(dyn_sky, 4)}).encode()
    head += b' ' * (-len(head) % 4)
    blob = struct.pack('<I', len(head)) + head + b''.join(np.ascontiguousarray(a).tobytes() for a in (pos, nrm, col, col2, sun, light, fire, idx))
    (DST / f'{name}.bin').write_bytes(gzip.compress(blob, 9))
    print(f'{name}: corners {len(p)} -> vertices {nv}, raw {len(blob) / 1e6:.1f} MB, gz {(DST / f"{name}.bin").stat().st_size / 1e6:.1f} MB')

print('dynSky', dyn_sky, ' sky on the floor: p10/50/90', np.percentile(SKY[floor], [10, 50, 90]).round(4))
print('steady p50/p90/p99', np.percentile(ST.max(1), [50, 90, 99]).round(4), ' fire', np.percentile(FI.max(1), [50, 90, 99]).round(4))
print('sunlit corners per key', (SUN > 0.5).sum(0))
