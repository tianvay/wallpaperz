"""Packs the raw Blender bake (bake_odyssey.py) into wallpapers/3d/mocha-odyssey-baked/bake/.

  terrain_sun0..3.png  RGBA, 4 sun keys each (key k -> file k>>2, channel k&3); 1 = sunlit
  terrain_light.png    RGB = night light encoded as x/(1+x), A = sky visibility
  solids.bin           static buildings: u32 header length, JSON header, then position f32x3, colour u8x4 (sRGB),
                       sun u8x16, light u8x4 (night rgb as x/(1+x), sky) per vertex and a u32 index
  trees.bin            per pine: sun u8x16 and sky u8, in instance order
Run with ComfyUI-free system Python:  python -I tools/bake/pack_odyssey.py
"""
import json, pathlib, struct
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / 'tools' / '_out' / 'bake'
DST = ROOT / 'wallpapers' / '3d' / 'mocha-odyssey-baked' / 'bake'
DST.mkdir(exist_ok=True)
L = lambda n: np.load(SRC / f'raw_{n}.npy')
u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
enc = lambda x: np.maximum(x, 0) / (1 + np.maximum(x, 0))
save = lambda a, n: Image.fromarray(a[::-1]).save(DST / n, optimize=True)   # Blender rows start at the bottom

# terrain
sun = np.clip(L('terrain_sun'), 0, 1)
for i in range(4):
    save(np.maximum(u8(sun[:, :, i * 4:i * 4 + 4]), 1), f'terrain_sun{i}.png')
sky = gaussian_filter(np.clip(L('terrain_sky')[:, :, 0], 0, 1), 1.0)
night = gaussian_filter(L('terrain_night'), (1.2, 1.2, 0))
save(np.concatenate([u8(enc(night)), np.maximum(u8(sky), 1)[:, :, None]], 2), 'terrain_light.png')

# solids: weld corners that share position and colour, averaging their light
P, C = L('solid_pos'), L('solid_col')
S, K, N = np.clip(L('solid_sun'), 0, 1), np.clip(L('solid_sky')[:, 0], 0, 1), np.maximum(L('solid_night'), 0)
srgb = u8(np.where(C <= 0.0031308, C * 12.92, 1.055 * np.power(np.maximum(C, 0), 1 / 2.4) - 0.055))
key = np.concatenate([np.round(P * 200).astype(np.int64), srgb.astype(np.int64)], 1)
uniq, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel()
cnt = np.bincount(inv).astype(np.float64)
avg = lambda a: np.stack([np.bincount(inv, a[:, j]) for j in range(a.shape[1])], 1) / cnt[:, None]
nv = len(uniq)
first = np.zeros(nv, np.int64); first[inv[::-1]] = np.arange(len(inv))[::-1]
pos = P[first].astype(np.float32)
col = np.concatenate([srgb[first], np.full((nv, 1), 255, np.uint8)], 1)
sunv = u8(avg(S))
light = np.concatenate([u8(enc(avg(N))), u8(avg(K[:, None]))], 1)
idx = inv.astype(np.uint32)
head = json.dumps({'vertices': nv, 'indices': len(idx)}).encode()
head += b' ' * (-len(head) % 4)
with open(DST / 'solids.bin', 'wb') as f:
    f.write(struct.pack('<I', len(head))); f.write(head)
    for a in (pos, col, sunv, light, idx): f.write(np.ascontiguousarray(a).tobytes())

# trees
ts, tk = np.clip(L('tree_sun'), 0, 1), np.clip(L('tree_sky'), 0, 1)
with open(DST / 'trees.bin', 'wb') as f:
    f.write(u8(ts).tobytes()); f.write(u8(tk).tobytes())

for p in sorted(DST.iterdir()): print(f'{p.name:20s} {p.stat().st_size / 1e6:6.2f} MB')
print('solid vertices', len(P), '->', nv)
