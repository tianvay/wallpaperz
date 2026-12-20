"""Turns photo textures into a strip of tileable grey detail layers for the 3D scenes' surface textures.

  python -I tools/surftex.py <out.png> <size> <layer.png> [<layer.png> ...]

Each layer: luminance, large-scale light removed (divided by a strong blur, so the mean is 1 everywhere), made
seamless (blended with a copy shifted by half, whose seams then lie in the middle), scaled to size x size and stored
as value / 2 (0.5 = unchanged). The layers are stacked top to bottom into one grey PNG; the page loads it as a
texture array and multiplies a surface's colour by 2 * value (see the Hollow Manor pages).
"""
import sys
import numpy as np
from PIL import Image

out, size, srcs = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
layers = []
for f in srcs:
    im = Image.open(f).convert('RGB')
    s = min(im.size); im = im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2))
    g = np.asarray(im, np.float64) / 255.0
    y = (0.2126 * g[..., 0] + 0.7152 * g[..., 1] + 0.0722 * g[..., 2]) ** (1 / 2.2) + 0.02      # perceptual luminance
    # divide by a wrap-around blur: remove the photo's light fall-off but keep the detail
    fq = np.fft.fftfreq(s); sig = s / 10
    bl = np.real(np.fft.ifft2(np.fft.fft2(y) * np.exp(-2 * (np.pi * sig) ** 2 * (fq[:, None] ** 2 + fq[None, :] ** 2))))
    d = y / np.maximum(bl, 1e-3)
    # seamless: near the edges take the copy shifted by half (continuous across the wrap)
    sh = np.roll(np.roll(d, s // 2, 0), s // 2, 1)
    u = np.abs(np.linspace(-1, 1, s))
    m = np.clip((np.maximum(u[None, :], u[:, None]) - 0.8) / 0.18, 0, 1); m = m * m * (3 - 2 * m)   # only a narrow band at the edges
    t = d * (1 - m) + sh * m
    t /= t.mean()
    a = Image.fromarray(np.clip(t / 2 * 255, 0, 255).astype(np.uint8), 'L').resize((size, size), Image.LANCZOS)
    layers.append(a)
    print(f, 'contrast (std)', round(float(t.std()), 3))
strip = Image.new('L', (size, size * len(layers)))
for i, a in enumerate(layers): strip.paste(a, (0, i * size))
strip.save(out, optimize=True)
print('saved', out, strip.size)
