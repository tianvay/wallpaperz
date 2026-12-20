"""Builds animated Catppuccin Mocha wallpapers from the images in wallpapers/_todos.

usage:  python -I build.py [scene ...]        (no args = all scenes)
Each scene: recolor -> effect mask (R water, G sky, B lights, A fog) -> overlay effects -> wallpapers/animated/mocha-<name>/
"""
import json, shutil, sys
from pathlib import Path
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import mocha
from masks import *
from scipy.spatial import ConvexHull

ROOT = Path(__file__).resolve().parent.parent
TODO = ROOT / 'wallpapers' / '_todos'
OUT = Path(__file__).parent / '_out'
ENGINE = Path(__file__).parent / 'engine' / 'engine.js'

V_SOFT = dict(keep_light=0.5, light_weight=0.3, vivid=0.6)   # balanced
V_VIVID = dict(keep_light=0.6, light_weight=0.15, vivid=1.0)  # keeps neon / warm lights


# ---------------------------------------------------------------------------------------------- scenes
def city():
    src = TODO / '5813490.jpg'
    a, L = load(src)
    fog = band(390, 520, 130) * 0.8
    far = small_bright(L, 22, 9, 6, rect(0, 405, 2560, 485))

    def post(bg, scene):
        # precise windows + an inpainted "lights off" layer: switching a window off shows exactly its own facade patch
        from city_windows import detect
        boxes, rgba, _ = detect(src, Image.fromarray(bg.astype(np.uint8)))
        scene['effects'].insert(0, dict(type='windows', src='windows_off.png', items=boxes, off=0.12, onTime=[12, 80], offTime=[4, 30]))
        return {'windows_off.png': Image.fromarray(rgba)}

    return dict(
        title='Mocha City', src=src, recolor=V_VIVID, post=post,
        mask=dict(a=fog),
        scene=dict(amp=dict(fog=0.3), fog=dict(color='lavender'), effects=[
            dict(type='beams', items=[
                dict(x=1570, y=60, w=200, h=200, color='teal', alpha=0.25),
                dict(x=1740, y=90, w=60, h=320, color='yellow', alpha=0.3),
                dict(x=1137, y=180, w=60, h=210, color='sky', alpha=0.3, sway=0.18),   # slowly sweeping searchlight
                dict(x=1815, y=110, w=110, h=240, color='teal', alpha=0.25)]),
            dict(type='glows', items=[
                dict(x=665, y=259, r=12, color='red', blink=True, speed=1.0, alpha=1),
                dict(x=745, y=259, r=12, color='red', blink=True, speed=1.0, alpha=1),
                dict(x=1137, y=383, r=12, color='red', blink=True, speed=0.8, alpha=1),
                dict(x=1737, y=405, r=12, color='red', blink=True, speed=0.9, alpha=1),
                dict(x=1290, y=312, r=60, color='teal', speed=0.6, alpha=0.35),
                dict(x=1785, y=1000, r=160, color='sky', speed=0.4, alpha=0.18)]),
            dict(type='stars', points=far, color='peach', scale=0.6, alpha=0.6),
            dict(type='plane', y=170, speed=16),
            dict(type='plane', y=125, speed=11, dir=-1),
            dict(type='shootingStar', x0=200, x1=2300, y0=110, y1=260, every=[15, 45], color='lavender')]))


def mountains():
    src = TODO / 'mountains-retreat-minimal-beautiful-4k-vl-2560x1440.jpg'
    a, L = load(src)
    lake = (YY > 1000) & (a[..., 2] > a[..., 0] + 15) & (L > 70)
    lake = nd.binary_opening(lake, iterations=2)
    clouds = (L > 215) & (rect(0, 40, 480, 330) | rect(1800, 100, 2450, 345) | rect(740, 180, 1050, 295))
    lights = (L > 150) & rect(935, 775, 1035, 828)      # cabin windows; the lantern only gets the round glow
    refl = rect(2020, 1203, 2095, 1238) & lake
    lake_in = nd.binary_erosion(lake, iterations=8)      # keep shorelines, boat and rocks crisp
    return dict(
        title='Mocha Mountains', src=src, recolor=V_SOFT,
        # a still mountain lake: no pixel warping, it lives through light lines, glints and rings
        mask=dict(b=soft(lights, 1.5), a=band(940, 1060, 80) * soft(L > 48, 3)),
        scene=dict(amp=dict(lights=1.2, fog=0.6), lightCell=12, fog=dict(color='text'), effects=[
            dict(type='streaks', points=sample(lake_in & (YY > 1070), 800, 3), colors=['text', 'lavender'], count=28, len=90, speed=5, alpha=0.25),
            dict(type='smoke', x=1003, y=762, drift=-16, rise=8, color='overlay2', alpha=0.2),
            # rings where the fishing line meets the water (left of the bow), now and then a "fish" on the lake
            dict(type='ripples', points=[[1878, 1204]] * 8 + sample(lake_in & (YY > 1080) & ~rect(1850, 1150, 2120, 1260), 12, 5),
                 every=[2.5, 6], size=18, color='text', alpha=0.45),
            dict(type='birds', y0=300, y1=430, count=5, color='surface0', alpha=0.45),
            # fireflies close to the viewer only: along the fence and shore, around the big trees; a few small ones at the cabin
            dict(type='motes', x0=600, x1=2350, y0=1300, y1=1420, count=14, colors=['yellow', 'yellow', 'peach'], core=True),
            dict(type='motes', x0=40, x1=640, y0=950, y1=1390, count=10, colors=['yellow', 'peach'], core=True),
            dict(type='motes', x0=2300, x1=2540, y0=900, y1=1360, count=5, colors=['yellow', 'peach'], core=True),
            dict(type='motes', x0=820, x1=1150, y0=760, y1=880, count=5, size=0.7, colors=['yellow'], core=True),
            dict(type='glows', items=[
                dict(x=953, y=815, r=34, color='yellow', speed=0.7, alpha=0.5, flicker=0.15),
                dict(x=990, y=815, r=34, color='yellow', speed=0.9, alpha=0.5, flicker=0.15),
                dict(x=1015, y=787, r=20, color='yellow', speed=0.6, alpha=0.4),
                dict(x=2030, y=1156, r=46, color='yellow', speed=1.3, alpha=0.65, flicker=0.25),
                dict(x=1935, y=24, r=110, color='rosewater', speed=0.3, alpha=0.3)]),
            dict(type='glints', points=sample(lake_in & (YY > 1060), 600), colors=['text', 'lavender', 'white'], count=30, size=12),
            dict(type='glints', points=sample(refl, 120, 2), colors=['yellow', 'peach'], count=14, size=10, alpha=0.8)]))


def tranquility():
    src = TODO / 'tranquility-minimal-4k-6q-2560x1440.jpg'
    a, L = load(src)
    stars = [s for s in small_bright(L, 20, 7, 6, rect(0, 0, 2560, 430)) if not (1450 < s[0] < 1780 and 330 < s[1] < 620)]
    river = (YY > 1092) & (XX > 920) & (XX < 1790) & (L > 115)
    river = nd.binary_opening(river, iterations=2)
    river_in = nd.binary_erosion(river, iterations=6)
    fg = soft((L < 100) | (YY > 800), 1.0)
    return dict(
        title='Mocha Tranquility', src=src, recolor=V_SOFT,
        # no pixel warping on the river: it shows flow through glints drifting downstream (towards the viewer)
        mask=dict(a=band(965, 1075, 55) * rect(480, 0, 2080, H) * soft(L > 70, 3)),
        fg=(fg, 380, 830),
        scene=dict(amp=dict(fog=0.4), fog=dict(color='pink'), effects=[
            dict(type='shootingStar', x0=200, x1=2300, y0=30, y1=330, every=[10, 35], color='rosewater'),
            # fireflies in the dark forests on both banks (kept off the water)
            dict(type='motes', x0=520, x1=1000, y0=1120, y1=1360, count=10, colors=['yellow', 'peach'], core=True, coreR=2.5),
            dict(type='motes', x0=1780, x1=2060, y0=1180, y1=1330, count=7, colors=['yellow', 'peach'], core=True, coreR=2.5),
            dict(type='streaks', points=sample(river_in, 800, 3), colors=['rosewater', 'text'], count=22, len=50, speed=1.5, alpha=0.3),
            dict(type='clouds', y0=520, y1=770, count=7, size=1.4, speed=0.8, alpha=0.7, colors=['rosewater', 'flamingo', 'pink']),
            dict(type='stars', points=stars, color='lavender'),
            dict(type='glows', items=[dict(x=1612, y=478, r=260, color='rosewater', speed=0.3, alpha=0.3)]),
            dict(type='glints', points=sample(river_in, 700), colors=['rosewater', 'pink', 'white'], count=45, size=14, drift=7)]))


def beach():
    src = TODO / 'wallpapersden.com_beach-minimalist-digital-art-5k_2560x1440.jpg'
    a, L = load(src)
    sea = (YY > 788) & (a[..., 2] > a[..., 0] + 12) & (L < 205)
    sea = nd.binary_opening(sea, iterations=2)
    foam = (YY > 780) & (L > 195) & (sat(a) < 0.2)
    skyref = a[:, 40:41, :]
    notsky = np.sqrt(((a - skyref) ** 2).sum(-1)) > 20
    fg = soft(notsky | (YY > 780), 1.0)
    sea_in = nd.binary_erosion(sea, iterations=10)
    foam = nd.binary_opening(foam, iterations=1)
    # Flat vector art: no pixel warping at all. Calm overlays in the same flat style instead.
    return dict(
        title='Mocha Beach', src=src, recolor=V_SOFT,
        mask=dict(),
        fg=(fg, 0, 800),
        layers={'foam.png': (soft(foam, 1.2), 780, 1440, 0.35)},
        scene=dict(effects=[
            dict(type='clouds', y0=140, y1=560, count=6, size=1.6, speed=0.7, alpha=0.6, colors=['rosewater', 'text', 'lavender']),
            dict(type='pulse', src='foam.png', y=780, min=0, max=0.6, speed=0.55, wave=dict(length=900, dir=-1)),   # swells run along the shore
            dict(type='streaks', points=sample(sea_in, 1200, 3), colors=['text', 'sky', 'lavender'], count=40, len=110, speed=5, alpha=0.28),
            dict(type='birds', y0=230, y1=480, count=4, color='surface0', alpha=0.55),
            dict(type='sailboat', y=785, x0=60, x1=690, speed=3, color='surface0', alpha=0.7),
            dict(type='ripples', points=sample(sea_in & (YY > 860), 40, 6), every=[4, 9], size=28, color='text', alpha=0.35),
            dict(type='glints', points=sample(sea_in, 900), colors=['text', 'white'], count=30, size=14, alpha=0.45)]))


def street():
    src = TODO / 'wallpapersden.com_k-lonely-japanese-city_2560x1440.jpg'
    a, L = load(src)
    road = poly([(0, 1262), (820, 1215), (1300, 1150), (1700, 1128), (2150, 1185), (2560, 1300), (2560, 1440), (0, 1440)])
    road &= ~rect(1735, 1000, 2110, 1212)
    skyp = poly([(880, 0), (2440, 0), (2440, 330), (2150, 330), (2000, 560), (1800, 690), (1700, 880), (1600, 960), (1500, 880), (1300, 500), (1150, 350), (880, 180)])
    sky = skyp & (L > 55) & (sat(a) > 0.25)
    warm = (a[..., 0] > 200) & (a[..., 1] > 130) & (L > 165) & (YY < 1180) & ~skyp
    boards = rect(675, 378, 798, 640) | rect(596, 746, 701, 890)
    lamps = [(2535, 701, 70), (1867, 816, 45), (1900, 834, 34), (2156, 733, 40), (2214, 694, 22)]
    road_in = nd.binary_erosion(road, iterations=6)
    near_dark = nd.binary_dilation(L < 85, iterations=14)
    stars = [p for p in small_bright(L, 28, 7, 5, skyp & (YY < 520) & ~near_dark)
             if sat(a)[int(p[1]), int(p[0])] < 0.4 and L[int(p[1]), int(p[0])] > 140]
    puddles = road_in & rect(640, 1195, 2150, 1435)          # the mirror-like part of the road
    shine = puddles & (L > 150)                             # reflections of the lights
    # A wet road stands still: no pixel warping. It lives through drips landing in the puddles
    # and small sparkles on the light reflections.
    return dict(
        title='Mocha Street', src=src, recolor=V_VIVID,
        mask=dict(),
        scene=dict(effects=[
            dict(type='stars', points=stars, color='rosewater', scale=0.9, alpha=0.9),
            dict(type='shootingStar', x0=1000, x1=2300, y0=20, y1=230, every=[12, 40], color='rosewater'),
            dict(type='plane', y=120, speed=12, dir=-1, x0=900, x1=2420),
            # drips landing in the puddles
            dict(type='ripples', points=sample(puddles, 400, 7), every=[0.4, 1.2], size=22, squash=0.26, width=1.4, color='rosewater', shade='crust', alpha=0.6),
            # sparkles on the light reflections
            dict(type='glints', points=sample(shine, 1500, 4), colors=['peach', 'yellow', 'rosewater', 'white'], count=40, size=8, alpha=0.55),
            # moths fluttering around the street lamps
            *[dict(type='motes', x0=x - 35, x1=x + 35, y0=y - 25, y1=y + 30, count=4, ax=[6, 18], ay=[4, 12], sizes=[3, 6],
                   colors=['peach', 'yellow'], alpha=0.6) for x, y, r in lamps[:4]],
            # fireflies in the bushes and planters
            dict(type='motes', x0=2160, x1=2540, y0=1000, y1=1230, count=8, colors=['yellow', 'yellow', 'peach'], core=True, coreR=2.5),
            dict(type='motes', x0=160, x1=700, y0=1030, y1=1180, count=6, colors=['yellow', 'peach'], core=True, coreR=2.5),
            # lamps breathe calmly; only the small balcony lamp stutters now and then like an old bulb
            dict(type='glows', items=[dict(x=x, y=y, r=r, color='peach', speed=0.5, alpha=0.45) for x, y, r in lamps[:4]] + [
                dict(x=2214, y=694, r=22, color='peach', speed=0.5, alpha=0.45, stutter=True),
                dict(x=737, y=508, r=170, color='sky', speed=0.5, alpha=0.2),
                dict(x=648, y=818, r=120, color='sky', speed=0.7, alpha=0.2)])]))


def dusk():
    src = TODO / 'minimalist-mountains-landscape-scenery-n4-2560x1440.jpg'
    a, L = load(src)
    stars = small_bright(L, 25, 9, 9, rect(0, 0, 2560, 320))
    # still lake between the shores: lighter than the navy shore and firs
    lake = rect(700, 962, 2420, 1222) & (L > 75)
    lake = nd.binary_opening(lake, iterations=3)
    lake_in = nd.binary_erosion(lake, iterations=8)
    lake_open = lake_in & (YY < 1060)          # upper part, above the reflected tree line
    # mountains, sun and everything below hide the clouds, birds and sun glow drawn behind them. The skyline is
    # traced coarsely (the thin cloud streaks and the soft sun halo fool a plain edge search), then snapped in
    # every column to the strongest color edge within 25 px.
    rough = [(0, 530), (125, 497), (150, 403), (175, 485), (215, 462), (265, 450), (280, 465), (340, 510), (390, 520),
             (480, 593), (540, 590), (580, 577), (660, 578), (710, 608), (772, 632), (800, 603), (840, 578), (883, 570),
             (930, 578), (965, 603), (988, 640), (993, 685), (1030, 676), (1160, 670), (1220, 640), (1325, 614),
             (1360, 620), (1500, 630), (1550, 598), (1590, 592), (1700, 520), (1725, 511), (1805, 562), (1850, 556),
             (1980, 610), (2055, 622), (2100, 595), (2170, 567), (2200, 548), (2270, 510), (2340, 460), (2400, 440),
             (2460, 388), (2520, 428), (2560, 428)]
    guess = np.interp(np.arange(W), *zip(*rough))
    step = np.sqrt((np.diff(a, axis=0) ** 2).sum(-1))
    top = np.empty(W, int)
    for x in range(W):
        ys = np.arange(int(guess[x]) - 25, int(guess[x]) + 25)
        # a real skyline stays different from the sky further down; a thin cloud streak returns to sky colour
        below = np.sqrt(((a[ys + 12, x] - a[ys - 3, x]) ** 2).sum(-1))
        top[x] = ys[int(np.minimum(step[ys, x], below).argmax())] + 1
    fg = soft(YY >= nd.median_filter(top, 5)[None, :], 0.8)
    return dict(
        title='Mocha Dusk', src=src, recolor=V_SOFT,
        # flat vector art: no pixel warping, only a thin mist drifting along the foot of the mountains
        mask=dict(a=band(870, 945, 45) * rect(640, 0, 2560, H) * soft(L > 70, 3)),
        fg=(fg, 0, 900),
        scene=dict(amp=dict(fog=0.5), fog=dict(color='pink'), effects=[
            dict(type='glows', layer='back', items=[dict(x=883, y=660, r=430, color='peach', speed=0.25, alpha=0.32)]),
            dict(type='streakClouds', y0=310, y1=560, count=9, speed=0.7),
            dict(type='birds', y0=420, y1=560, count=4, color='surface0', alpha=0.5, layer='back'),
            dict(type='stars', points=stars, color='rosewater', scale=0.9),
            dict(type='shootingStar', x0=150, x1=2400, y0=20, y1=260, every=[10, 35], color='rosewater'),
            dict(type='streaks', points=sample(lake_in, 900, 3), colors=['rosewater', 'pink', 'text'], count=26, len=90, speed=4, alpha=0.3),
            dict(type='ripples', points=sample(lake_in & (YY > 1000), 30, 5), every=[3, 8], size=22, color='rosewater', alpha=0.35),
            dict(type='glints', points=sample(lake_open, 700), colors=['rosewater', 'peach', 'white'], count=30, size=12, alpha=0.5),
            # fireflies in the dark firs on both shores
            dict(type='motes', x0=40, x1=1050, y0=1020, y1=1380, count=14, colors=['yellow', 'yellow', 'peach'], core=True, coreR=2.5),
            dict(type='motes', x0=1830, x1=2480, y0=1180, y1=1360, count=8, colors=['yellow', 'peach'], core=True, coreR=2.5)]))


def citadel_prep(im):
    """Paints the flock of birds out of the sky: dark specks against the smooth gradient are replaced by a
    quadratic fit of the surrounding sky."""
    a = np.asarray(im.convert('RGB')).astype(float)
    L = a @ [0.299, 0.587, 0.114]
    x0, y0, x1, y1 = 1300, 440, 1640, 600
    birds = nd.binary_dilation((nd.median_filter(L, 25) - L > 12) & rect(x0, y0, x1, y1), iterations=5)
    ys, xs = np.mgrid[y0:y1, x0:x1] / 1000.0
    A = np.stack([np.ones_like(xs), xs, ys, xs * xs, xs * ys, ys * ys], -1).reshape(-1, 6)
    keep = ~birds[y0:y1, x0:x1].reshape(-1)
    w = soft(birds, 2.0)[y0:y1, x0:x1]
    for c in range(3):
        v = a[y0:y1, x0:x1, c].reshape(-1)
        fit = (A @ np.linalg.lstsq(A[keep], v[keep], rcond=None)[0]).reshape(w.shape)
        a[y0:y1, x0:x1, c] = a[y0:y1, x0:x1, c] * (1 - w) + fit * w
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


MOON = (1010, 300, 62)      # x, y, radius: high above where the sun set, so the painted rim light still fits


def citadel_night_prep(im, lights):
    """Sunset -> moonlit night: paints the sun out, grades everything cool and dark in Oklab (except the warm
    window and lantern light, `lights` = soft mask), then paints a full moon."""
    a = np.asarray(im).astype(float) / 255
    L = a @ [0.299, 0.587, 0.114] * 255
    # 1. the sun: replace the sky around it (not the hills in front) by a smooth fit of the sky further out
    sx, sy = 831, 765
    d = np.hypot(XX - sx, YY - sy)
    sunny = (d < 100) & (L > 150) & (a[..., 0] > a[..., 2])
    s = nd.gaussian_filter(a * 255, (1.5, 1.5, 0))
    g = np.maximum(np.abs(np.diff(s, axis=0, append=s[-1:])).sum(-1), np.abs(np.diff(s, axis=1, append=s[:, -1:])).sum(-1))
    lab, _ = nd.label(g < 4)
    sky = np.isin(lab, np.unique(lab[0][lab[0] > 0]))
    # the sun sets behind a far ridge whose pink is close to the sky: its top (the sun's lower edge) is traced per
    # column (ridge pink has more blue than green, sky and sun less) and only the sky above it is replaced
    ridge = np.full(W, H)
    for x in range(sx - 400, sx + 400):
        r = a[700:870, x, 2] > a[700:870, x, 1] + 5 / 255
        if r.any(): ridge[x] = 700 + int(np.argmax(r))
    ridge = nd.median_filter(ridge, 5)
    above = np.clip(ridge[None, :] - YY, 0, 1)
    region = (sky | nd.binary_dilation(sunny, iterations=4)) & (d < 260) & (above > 0)
    ring = sky & (d > 260) & (d < 380) & (YY < sy + 20) & (above > 0)
    x0, y0, x1, y1 = sx - 380, sy - 380, sx + 380, sy + 60
    ys, xs = np.mgrid[y0:y1, x0:x1]
    feats = lambda X, Y: np.stack([np.ones_like(X), X, Y, X * X, X * Y, Y * Y], -1).reshape(-1, 6)
    A = feats((xs - sx) / 300.0, (ys - sy) / 300.0)
    k = ring[y0:y1, x0:x1].reshape(-1)
    w = (np.maximum(soft(region, 3), region) * above * np.clip((260 - d) / 90, 0, 1))[y0:y1, x0:x1]
    for c in range(3):
        fit = (A @ np.linalg.lstsq(A[k], a[y0:y1, x0:x1, c].reshape(-1)[k], rcond=None)[0]).reshape(w.shape)
        a[y0:y1, x0:x1, c] = a[y0:y1, x0:x1, c] * (1 - w) + fit * w
    # 2. night grade: darker, warm hues turned towards moonlit blue/lavender, a little less chroma
    lab = mocha.oklab(a)
    Lk, ca, cb = lab[..., 0], lab[..., 1], lab[..., 2]
    C = np.hypot(ca, cb)
    hue = np.arctan2(cb, ca)
    target = np.deg2rad(275)                       # Oklab hue of a cool lavender blue
    turn = np.angle(np.exp(1j * (target - hue)))   # shortest way round
    warmth = np.clip(np.cos(hue - np.deg2rad(40)), 0, 1)    # 1 = orange/peach/pink sunset light
    hue2 = hue + turn * (0.8 + 0.2 * warmth)                # warm leftovers (rim light on walls, posts, roofs) turn fully cool
    C2 = C * (0.75 - 0.35 * warmth) + 0.012
    Ln = 0.1 + 0.62 * Lk ** 1.25                   # deeper shadows, highlights kept as moonlight
    night = np.stack([Ln, C2 * np.cos(hue2), C2 * np.sin(hue2)], -1)
    out = mocha.from_oklab(night)
    lw = np.clip(lights, 0, 1)[..., None]
    out = out * (1 - lw) + a * lw
    # 3. the full moon: soft limb, limb darkening and a few grey maria
    mx, my, mr = MOON
    dm = np.hypot(XX - mx, YY - my)
    disc = np.clip(mr + 0.8 - dm, 0, 1)
    rng = np.random.default_rng(3)
    maria = np.zeros((H, W))
    for _ in range(9):
        ang, rr = rng.uniform(0, 6.28), rng.uniform(0, 0.65) * mr
        cx, cy, rad = mx + np.cos(ang) * rr, my + np.sin(ang) * rr, rng.uniform(0.15, 0.35) * mr
        maria = np.maximum(maria, np.clip(1 - np.hypot(XX - cx, YY - cy) / rad, 0, 1) ** 0.7 * rng.uniform(0.5, 1))
    shade = (1 - 0.18 * (dm / mr) ** 2) * (1 - 0.13 * maria)
    moon = np.array([0.97, 0.95, 0.92])[None, None] * shade[..., None]
    out = out * (1 - disc[..., None]) + moon * disc[..., None]
    return Image.fromarray((out.clip(0, 1) * 255 + 0.5).astype(np.uint8))


def citadel(night=False):
    # source: the 1672x941 original upscaled with `python upscale.py <original> castle_1440p_upscaled.png`
    src = TODO / 'castle_1440p_upscaled.png'
    img = citadel_prep(Image.open(src))
    a = np.asarray(img).astype(float)
    L = a @ [0.299, 0.587, 0.114]
    # sky = everything reachable from the top edge without crossing a colour edge (painted clouds, which touch the
    # mountains, count as foreground; overlay clouds pass behind them)
    s = nd.gaussian_filter(a, (1.5, 1.5, 0))
    g = np.maximum(np.abs(np.diff(s, axis=0, append=s[-1:])).sum(-1), np.abs(np.diff(s, axis=1, append=s[:, -1:])).sum(-1))
    lab, _ = nd.label(g < 4)
    sky = nd.binary_fill_holes(nd.binary_closing(np.isin(lab, np.unique(lab[0][lab[0] > 0])), iterations=2))
    fg = soft(~sky, 0.8)
    # a dim sky full of faint stars above the sunset (only a few are painted)
    rng = np.random.default_rng(7)
    stars = small_bright(L, 18, 7, 6, sky & (YY < 300) & (XX < 1850))   # the cloud streaks top right fool the search
    stars += [[int(x), int(y), int(rng.integers(2, 6))] for x, y in zip(rng.uniform(0, W, 160), rng.uniform(0, 330, 160))
              if sky[int(y), int(x)]][:45]
    # falling water: the lighter pixels inside the falls' outline
    falls = poly([(2078, 762), (2165, 752), (2140, 1030), (2010, 1030)]) & (L > 112)
    falls = nd.binary_opening(falls, iterations=1)
    # sea of fog: the light, unsaturated valley; kept away from the dark firs so they never wobble
    fog = (YY > 880) & (L > 118) & ~sky
    fog = nd.binary_opening(fog, iterations=3)
    fog_in = nd.binary_erosion(fog, iterations=7)
    # lit windows (small warm specks in the castle) and the lantern panes breathe through the B channel
    # (yellow-orange: green well above blue; the pink sunset rim light on walls and snow has green ~ blue)
    warm = (a[..., 0] > a[..., 2] + 25) & (a[..., 1] > a[..., 2] + 14) & (L - nd.median_filter(L, 15) > 18)
    # only specks set in dark masonry count (the mountain behind is light snow)
    masonry = nd.median_filter(L, 31) < 125
    windows = warm & (rect(1750, 500, 2350, 680) | rect(1745, 770, 1775, 805)) & masonry
    panes = warm & rect(350, 780, 412, 840)
    gate = warm & rect(1150, 740, 1300, 820) & masonry
    # the near cliff (dark, bottom left): mist banks stay behind its edge
    lab, _ = nd.label(nd.binary_opening(L < 80, iterations=2) & (YY > 800))
    cliff = lab == lab[1400, 100]
    edge = [(int(np.nonzero(cliff[y])[0].max()) + 4 if cliff[y].any() else 0, y) for y in range(800, H, 20)]
    behind = [(0, 0), (W, 0), (W, H), (edge[-1][0], H)] + edge[::-1]
    lantern = (381, 806)
    if night:
        lights = soft(nd.binary_dilation(windows | panes | gate, iterations=2), 1.5)
        img = citadel_night_prep(img, lights)
        return citadel_night_scene(img, stars, falls, fog, fog_in, fg, behind, windows, panes, lantern)
    return dict(
        title='Mocha Citadel', src=img, recolor=V_SOFT,
        mask=dict(r=soft(falls, 1.2), g=soft(fog_in, 4) * band(930, 1440, 60), b=soft(windows, 1.2) + soft(panes, 1.5) * 0.6,
                  a=band(960, 1440, 80) * soft(fog, 6)),
        fg=(fg, 250, 760),
        # the fog sea rolls: a large, faster warp than a sky would get, plus a brighter haze drifting over it
        scene=dict(amp=dict(water=0.5, sky=2.6, lights=1.5, fog=0.75), fall=1.2, lightCell=10,
                   skyFlow=dict(speed=4, scale=1.6, shade=0.32), fog=dict(color='text', speed=2.5), effects=[
            # behind the silhouettes: tapered clouds drifting past the castle and the mountains
            dict(type='streakClouds', y0=300, y1=640, count=8, speed=0.6),
            dict(type='stars', points=stars, color='rosewater', scale=0.8, alpha=0.8),
            dict(type='shootingStar', x0=200, x1=2300, y0=20, y1=260, every=[12, 40], color='rosewater'),
            # the low sun breathes, a soft bloom over the hills
            dict(type='glows', items=[dict(x=831, y=770, r=420, color='peach', speed=0.22, alpha=0.26),
                                      dict(x=831, y=775, r=130, color='yellow', speed=0.3, alpha=0.22)]),
            # mist banks rolling slowly through the valley, the fog sea itself wobbles in the GL layer
            dict(type='haze', x0=500, x1=2600, y0=930, y1=1400, count=10, w=520, h=70, color='lavender', alpha=0.24, speed=14, clip=behind),
            dict(type='haze', x0=900, x1=2600, y0=1150, y1=1440, count=7, w=700, h=110, color='text', alpha=0.18, speed=10, clip=behind),
            # spray rising where the falls vanish into the fog
            dict(type='smoke', x=2060, y=1010, drift=6, rise=14, rate=3, color='text', alpha=0.22),
            dict(type='smoke', x=2110, y=1015, drift=-4, rise=12, rate=3, color='lavender', alpha=0.2),
            # bats circling the keep
            dict(type='bats', x=2000, y=430, rx=[50, 200], ry=[20, 80], count=7, color='#555a78', alpha=0.9, size=0.55),
            dict(type='bats', x=2290, y=520, rx=[30, 100], ry=[15, 40], count=3, color='#5b6080', alpha=0.85, size=0.45),
            # glowing windows: a soft halo on the bigger ones, the aqueduct gatehouse and the lower door
            dict(type='glows', items=[dict(x=x, y=y, r=r, color='peach', speed=sp, alpha=al) for x, y, r, sp, al in [
                (1829, 563, 26, 0.5, 0.25), (1960, 553, 30, 0.4, 0.3), (1982, 632, 30, 0.6, 0.35), (1910, 640, 22, 0.7, 0.3),
                (2245, 652, 26, 0.5, 0.3), (1760, 788, 30, 0.55, 0.4), (1225, 776, 20, 0.6, 0.25)]]),
            # the lantern: dim, a slow uneven flicker shared by the flame, its halo and the light on the rock
            dict(type='glows', items=[
                dict(x=lantern[0], y=lantern[1], r=46, color='yellow', speed=0.9, alpha=0.5, flicker=0.14, ph=1.0),
                dict(x=lantern[0], y=lantern[1] + 6, r=150, color='peach', speed=0.9, alpha=0.2, flicker=0.14, ph=1.0),
                dict(x=lantern[0] - 20, y=lantern[1] + 120, r=260, color='peach', speed=0.9, alpha=0.07, flicker=0.1, ph=1.0)]),
            # moths around the lantern, fireflies in the grass on the cliff
            dict(type='motes', x0=lantern[0] - 30, x1=lantern[0] + 30, y0=lantern[1] - 30, y1=lantern[1] + 25, count=3,
                 ax=[8, 24], ay=[6, 16], sizes=[3, 5], colors=['peach', 'yellow'], alpha=0.55),
            dict(type='motes', x0=40, x1=560, y0=830, y1=960, count=7, colors=['yellow', 'peach'], core=True, coreR=2.2, size=0.8)]))


def citadel_night_scene(img, stars, falls, fog, fog_in, fg, behind, windows, panes, lantern):
    mx, my, mr = MOON
    rng = np.random.default_rng(11)
    # far more stars at night, fewer close to the moon's glare
    stars = stars + [[int(x), int(y), int(rng.integers(2, 7))] for x, y in zip(rng.uniform(0, W, 400), rng.uniform(0, 520, 400))
                     if np.hypot(x - mx, y - my) > 230 and (y < 330 or x > 1100 and x < 1700)][:110]
    return dict(
        title='Mocha Citadel Night', src=img, recolor=V_SOFT,
        mask=dict(r=soft(falls, 1.2), g=soft(fog_in, 4) * band(930, 1440, 60), b=soft(windows, 1.2) + soft(panes, 1.5) * 0.6,
                  a=band(960, 1440, 80) * soft(fog, 6)),
        fg=(fg, 250, 760),
        scene=dict(amp=dict(water=0.45, sky=2.6, lights=1.8, fog=0.6), fall=1.1, lightCell=10,
                   skyFlow=dict(speed=4, scale=1.6, shade=0.36), fog=dict(color='lavender', speed=2.5), effects=[
            # moonlight halo in the back, so passing clouds veil it
            dict(type='glows', layer='back', items=[dict(x=mx, y=my, r=330, color='lavender', speed=0.15, alpha=0.2),
                                                    dict(x=mx, y=my, r=mr * 2.1, color='rosewater', speed=0.2, alpha=0.32)]),
            dict(type='streakClouds', y0=270, y1=640, count=9, speed=0.5, colors=['overlay2', 'lavender', 'subtext1']),
            dict(type='stars', points=stars, color='rosewater', scale=0.75, alpha=1.0),
            dict(type='shootingStar', x0=200, x1=2300, y0=20, y1=300, every=[10, 30], color='rosewater'),
            dict(type='haze', x0=500, x1=2600, y0=930, y1=1400, count=10, w=520, h=70, color='lavender', alpha=0.17, speed=14, clip=behind),
            dict(type='haze', x0=900, x1=2600, y0=1150, y1=1440, count=7, w=700, h=110, color='overlay2', alpha=0.14, speed=10, clip=behind),
            dict(type='smoke', x=2060, y=1010, drift=6, rise=14, rate=3, color='lavender', alpha=0.18),
            dict(type='smoke', x=2110, y=1015, drift=-4, rise=12, rate=3, color='overlay2', alpha=0.16),
            dict(type='bats', x=2000, y=430, rx=[50, 200], ry=[20, 80], count=8, color='#3e4260', alpha=0.9, size=0.55),
            dict(type='bats', x=2290, y=520, rx=[30, 100], ry=[15, 40], count=3, color='#43476a', alpha=0.85, size=0.45),
            dict(type='glows', items=[dict(x=x, y=y, r=r * 1.3, color='peach', speed=sp, alpha=al * 1.4) for x, y, r, sp, al in [
                (1829, 563, 26, 0.5, 0.25), (1960, 553, 30, 0.4, 0.3), (1982, 632, 30, 0.6, 0.35), (1910, 640, 22, 0.7, 0.3),
                (2245, 652, 26, 0.5, 0.3), (1760, 788, 30, 0.55, 0.4), (1225, 776, 20, 0.6, 0.25)]]),
            # the lantern stays dim and matte, but in the dark its light now reaches the rock
            dict(type='glows', items=[
                dict(x=lantern[0], y=lantern[1], r=50, color='yellow', speed=0.9, alpha=0.55, flicker=0.14, ph=1.0),
                dict(x=lantern[0], y=lantern[1] + 6, r=170, color='peach', speed=0.9, alpha=0.22, flicker=0.14, ph=1.0),
                dict(x=lantern[0] - 20, y=lantern[1] + 130, r=300, color='peach', speed=0.9, alpha=0.09, flicker=0.1, ph=1.0)]),
            dict(type='motes', x0=lantern[0] - 30, x1=lantern[0] + 30, y0=lantern[1] - 30, y1=lantern[1] + 25, count=3,
                 ax=[8, 24], ay=[6, 16], sizes=[3, 5], colors=['peach', 'yellow'], alpha=0.6),
            dict(type='motes', x0=40, x1=600, y0=830, y1=980, count=12, colors=['yellow', 'yellow', 'peach'], core=True, coreR=2.2, size=0.8),
            dict(type='motes', x0=2300, x1=2540, y0=960, y1=1150, count=6, colors=['yellow', 'peach'], core=True, coreR=2, size=0.7)]))


def attic():
    # source: made with ChatGPT, then upscaled with `python upscale.py attic.png attic_2560.png`
    src = TODO / 'attic_2560.png'
    a, L = load(src)
    r, g = a[..., 0], a[..., 1]
    # round window glass: the window's ellipse minus the dark bars and cat, the hanging plant and the cushion
    ell = ((XX - 1918) / 488) ** 2 + ((YY - 515) / 462) ** 2 < 1
    dark = nd.binary_dilation(nd.binary_opening(L < 50, iterations=2), iterations=2)
    leaf = nd.binary_dilation(nd.binary_opening((g > r + 3) & (XX > 2270), iterations=1), iterations=5)
    leaf = nd.binary_fill_holes(nd.binary_closing(leaf, iterations=6))
    cushion = poly([(1740, 1010), (1755, 948), (1850, 905), (2270, 900), (2270, 1010)])
    glass = nd.binary_opening(ell & ~dark & ~leaf & ~cushion, iterations=3)
    lab, n = nd.label(glass)
    glass = nd.binary_fill_holes(np.isin(lab, 1 + np.nonzero(nd.sum(glass, lab, range(1, n + 1)) > 20000)[0]))
    GX, GY, GX1, GY1 = 1420, 40, 2420, 1000          # the glass mask is stored cropped to this box
    # lit city windows (warm against the purple dusk) and the sleeping cat
    # (only window-sized spots: the bars' warm rims are long and thin and must not flicker)
    lab, _ = nd.label(nd.binary_dilation(glass & (r > g + 40) & (L > 90), iterations=1))
    wins = [s for s in nd.find_objects(lab) if 4 <= s[1].stop - s[1].start <= 30 and 4 <= s[0].stop - s[0].start <= 34]
    lit = np.zeros_like(glass)
    for s in wins: lit[s] = True
    cat = nd.binary_fill_holes(nd.binary_closing((L < 42) & rect(1850, 790, 2215, 968), iterations=3))
    lab, n = nd.label(cat)
    cat = lab == 1 + int(np.argmax(nd.sum(cat, lab, range(1, n + 1))))
    CX, CY, CX1, CY1 = 1845, 780, 2220, 975
    # hanging plants sway a little more towards their tips
    zones = rect(40, 30, 470, 720) | rect(1110, 230, 1420, 730) | rect(2270, 300, 2560, 820) | rect(650, 560, 790, 830)
    leaves = nd.binary_opening((g > r + 9) & zones, iterations=1)
    plants = nd.binary_closing(nd.binary_dilation(leaves, iterations=6), iterations=8)
    plants = soft(plants, 4) * np.clip((YY - 60) / 500, 0.15, 1)
    sky = soft(nd.binary_erosion(glass, iterations=12) & (YY < 560), 3)   # kept clear of the bars' and frame's rims

    def post(bg, scene):
        boxes = []
        ring_of = lambda s: (slice(max(s[0].start - 5, 0), s[0].stop + 5), slice(max(s[1].start - 5, 0), s[1].stop + 5))
        for s in wins:
            h, w = s[0].stop - s[0].start, s[1].stop - s[1].start
            rs = ring_of(s); ring = np.ones(bg[rs].shape[:2], bool)
            ring[s[0].start - rs[0].start:s[0].stop - rs[0].start, s[1].start - rs[1].start:s[1].stop - rs[1].start] = False
            c = np.median(bg[rs][ring], axis=0).astype(int)
            boxes.append([s[1].start, s[0].start, w, h, '#%02x%02x%02x' % tuple(c)])
        scene['effects'].insert(0, dict(type='windows', items=boxes, off=0.15, onTime=[15, 90], offTime=[5, 30], fade=0.8))
        gm = Image.fromarray((soft(glass, 1)[GY:GY1, GX:GX1] * 255).astype(np.uint8))
        glass_rgba = Image.merge('RGBA', [gm.point(lambda v: 255)] * 3 + [gm])
        catm = soft(cat, 0.8)[CY:CY1, CX:CX1]
        cat_rgba = Image.fromarray(np.dstack([bg[CY:CY1, CX:CX1], catm * 255]).astype(np.uint8))
        return {'glass.png': glass_rgba, 'cat.png': cat_rgba}

    return dict(
        title='Mocha Attic', src=src, recolor=V_VIVID, post=post,
        mask=dict(g=np.maximum(sky * 0.5, plants * 0.22), b=soft(nd.binary_dilation(lit, iterations=1), 1),
                  a=soft(glass, 2) * band(640, 860, 90) * 0.8),
        scene=dict(amp=dict(lights=1.6, fog=0.45, sky=1), lightCell=12, skyFlow=dict(speed=0.8), fog=dict(color='overlay2', speed=1.6),
                   effects=[
            dict(type='rain', mask='glass.png', x=GX, y=GY, count=260, len=46, speed=950, slant=0.1, color='lavender', alpha=0.28,
                 drops=80, flash=dict(every=[25, 70], color='lavender', alpha=0.45, room=0.07)),
            dict(type='breathe', src='cat.png', x=CX, y=CY, amount=0.014, speed=1.7),
            dict(type='glows', items=[dict(x=2165, y=490, r=14, color='red', blink=True, speed=0.7, alpha=1)]),
            # candle, lantern and desk lamp
            dict(type='glows', items=[
                dict(x=1334, y=1052, r=70, color='peach', speed=1.1, flicker=0.35, alpha=0.55),
                dict(x=1334, y=1062, r=200, color='peach', speed=0.9, flicker=0.2, alpha=0.18),
                dict(x=2311, y=1052, r=80, color='peach', speed=1.3, flicker=0.35, alpha=0.5),
                dict(x=2311, y=1070, r=230, color='peach', speed=1.0, flicker=0.2, alpha=0.16),
                dict(x=992, y=800, r=110, color='yellow', speed=0.4, alpha=0.3),
                dict(x=1000, y=1000, r=330, color='peach', speed=0.3, alpha=0.08)]),
            # fairy lights along the beam
            dict(type='glows', items=[dict(x=x, y=y, r=46, color=c, speed=sp, alpha=0.55, flicker=0.15) for x, y, c, sp in
                                      [(577, 279, 'peach', 0.7), (728, 271, 'yellow', 1.1), (866, 234, 'peach', 0.9),
                                       (1003, 168, 'yellow', 1.3), (1145, 68, 'peach', 0.8)]]),
            dict(type='smoke', x=1470, y=1040, color='text', rise=14, drift=3, rate=3, alpha=0.08),
            # dust in the lamp's light cone
            dict(type='motes', x0=880, x1=1150, y0=850, y1=1100, count=14, colors=['peach', 'yellow', 'rosewater'],
                 sizes=[3, 6], ax=[10, 30], ay=[10, 30], alpha=0.5)]))


def temple_sprites(orig, clean, boxes):
    """Cutouts of the creatures in `boxes` ({name: (x0,y0,x1,y1)}): alpha from how far the original departs from the
    retouched background, colour un-premultiplied so that drawing the cutout over `clean` restores the original."""
    out = {}
    for name, (x0, y0, x1, y1) in boxes.items():
        o, c = orig[y0:y1, x0:x1], clean[y0:y1, x0:x1]
        a = np.clip((np.abs(o - c).max(-1) - 4) / 26, 0, 1)
        col = c + (o - c) / np.maximum(a, 1e-3)[..., None]
        out[name] = Image.fromarray(np.dstack([np.clip(col, 0, 255), a * 255]).astype(np.uint8))
    return out


def temple():
    # source: made with Gemini (1376x768), then upscaled with `python upscale.py temple.jpg temple_2560.png`
    src = TODO / 'temple_2560.png'
    a, L = load(src)
    r, g = a[..., 0], a[..., 1]
    # creatures that get animated: cut out, and painted out of the background
    boxes = dict(j1=(815, 315, 920, 495), j2=(515, 470, 665, 680), j3=(1715, 235, 1875, 465), j4=(1975, 390, 2058, 480),
                 j5=(1925, 500, 2025, 665), manta=(1325, 325, 1535, 462), fish=(1155, 505, 1455, 625))
    # jellies take their glow halo along, so their boxes get a margin
    boxes = {k: (b if k in ('manta', 'fish') else (b[0] - 40, b[1] - 40, b[2] + 40, b[3] + 40)) for k, b in boxes.items()}
    clean = a.copy()
    for name, (x0, y0, x1, y1) in boxes.items():
        # work in a wider area so the fill has water all around it to draw from
        X0, Y0, X1, Y1 = x0 - 50, y0 - 50, x1 + 50, y1 + 50
        crop, cl = clean[Y0:Y1, X0:X1], L[Y0:Y1, X0:X1]
        water = nd.median_filter(cl, 121)
        inbox = np.zeros(cl.shape, bool); inbox[y0 - Y0:y1 - Y0, x0 - X0:x1 - X0] = True
        if name.startswith('j'):   # the jelly plus its glow: everything within 24 px of the lavender/pink body
            core = nd.binary_opening((crop[..., 0] > crop[..., 1] + 3) & inbox, iterations=1)
            thin = (cl - nd.median_filter(cl, 15) > 5) & nd.binary_dilation(core, iterations=90)   # pale tentacles
            obj = nd.binary_dilation(core | thin, iterations=20) & inbox
        elif name == 'manta': obj = nd.binary_dilation((cl < water - 5) & inbox, iterations=6) & inbox
        else:                      # fish: small bright specks only (not the edge of the light shaft)
            lab, n = nd.label((cl > nd.median_filter(cl, 31) + 10) & inbox)
            sz = nd.sum(np.ones_like(cl), lab, range(1, n + 1))
            obj = nd.binary_dilation(np.isin(lab, 1 + np.nonzero(sz < 500)[0]), iterations=5) & inbox
        known = (~obj).astype(float)
        fill = crop.copy()
        for sig in (32, 16, 8, 4):   # normalized convolution: wide first, then finer wherever enough water is near
            num = np.stack([nd.gaussian_filter(crop[..., k] * known, sig) for k in range(3)], -1)
            den = nd.gaussian_filter(known, sig)[..., None]
            ok = obj & (den[..., 0] > 0.15)
            fill[ok] = (num / np.maximum(den, 1e-6))[ok]
            if sig == 32: fill[obj & ~ok] = (num / np.maximum(den, 1e-6))[obj & ~ok]
        clean[Y0:Y1, X0:X1] = np.where(obj[..., None], fill, crop)
    clean_img = Image.fromarray(clean.clip(0, 255).astype(np.uint8))
    BLEND = 0.45

    def post(bg, scene):
        orig = np.asarray(Image.blend(mocha.recolor(Image.fromarray(a.astype(np.uint8)), **V_VIVID),
                                      Image.fromarray(a.astype(np.uint8)), BLEND)).astype(float)
        return {f'{k}.png': v for k, v in temple_sprites(orig, bg, {k: b for k, b in boxes.items() if k != 'fish'}).items()}

    # kelp sways more towards the tips; the floor and the surface are left still
    kelp = np.clip((560 - XX) / 60, 0, 1) + np.clip((XX - 2010) / 60, 0, 1)
    kelp = np.clip(kelp + rect(830, 880, 950, 1130) + rect(1475, 860, 1575, 1170), 0, 1)
    kelp = soft(kelp > 0.5, 8) * np.clip((1350 - YY) / 1000, 0.1, 1)
    surface = band(0, 140, 40)
    floor = band(1170, 1340, 70) * soft(rect(400, 0, 2150, H), 30)
    jelly = lambda k, glow, period: dict(src=f'{k}.png', x=boxes[k][0], y=boxes[k][1], kind='jelly', glow=glow, period=period)
    return dict(
        title='Mocha Temple', src=clean_img, recolor=V_VIVID, blend=BLEND, post=post,
        mask=dict(r=surface, g=kelp * 0.8, a=floor),
        scene=dict(amp=dict(water=2.2, sky=1, fog=0.3), sparkle=0.7, skyFlow=dict(speed=1.4, scale=0.8), fog=dict(color='sky', speed=1.4), effects=[
            dict(type='rays', items=[
                dict(x0=420, w0=200, x1=1150, w1=420, y0=0, y1=1050, color='sky', alpha=0.10, speed=0.25),
                dict(x0=760, w0=110, x1=1450, w1=260, y0=0, y1=1000, color='lavender', alpha=0.08, speed=0.33),
                dict(x0=1250, w0=90, x1=1800, w1=220, y0=0, y1=900, color='sky', alpha=0.06, speed=0.2, sway=40)]),
            dict(type='school', x0=1150, x1=1500, y0=510, y1=620, count=11, size=8, colors=['text', 'sky', 'text'], alpha=0.75, speed=0.06, spread=80),
            dict(type='sprites', items=[
                dict(src='manta.png', x=boxes['manta'][0], y=boxes['manta'][1], kind='swim', speed=9, dir=-1, wave=25, flap=0.8, fx0=560, fx1=2010),
                jelly('j1', 'lavender', 3.4), jelly('j2', 'lavender', 3.9), jelly('j3', 'mauve', 4.4),
                jelly('j4', 'pink', 2.8), jelly('j5', 'pink', 3.1)]),
            dict(type='bubbles', sources=[[960, 1040], [1060, 1180], [1520, 1120], [1790, 1060], [495, 1250], [1990, 1290]],
                 every=[1.5, 5], top=190, size=6, color='sky', alpha=0.5),
            dict(type='glows', items=[
                dict(x=490, y=1262, r=60, color='lavender', speed=0.5, alpha=0.45),
                dict(x=662, y=1310, r=55, color='teal', speed=0.7, alpha=0.45),
                dict(x=1994, y=1300, r=55, color='peach', speed=0.6, alpha=0.4),
                dict(x=1950, y=1185, r=45, color='mauve', speed=0.45, alpha=0.3)]),
            # drifting specks in the water ("marine snow")
            dict(type='motes', x0=420, x1=2150, y0=200, y1=1150, count=45, colors=['text', 'sky', 'lavender'],
                 sizes=[2, 5], ax=[20, 60], ay=[20, 50], alpha=0.35)]))


def greenhouse():
    # source: made with ChatGPT, then upscaled with `python upscale.py greenhouse.png greenhouse_2560.png`
    # ChatGPT gave the watering can two spouts; greenhouse_fixed.png is its corrected edit (upscaled the same way),
    # and only the can is taken from it
    a, _ = load(TODO / 'greenhouse_2560.png')
    fixed, _ = load(TODO / 'greenhouse_fixed_2560.png')
    k = soft(rect(1050, 790, 1300, 1010), 12)[..., None]
    a = a * (1 - k) + fixed * k
    L = a @ [0.299, 0.587, 0.114]
    src = Image.fromarray(a.clip(0, 255).astype(np.uint8))
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # glass panes: night sky and distant trees seen through the glass (blue-violet; not leaves, not the black iron)
    pane = nd.binary_opening((b > r + 8) & (b > g + 12) & (L > 38) & (L < 150) & (YY < 1000), iterations=2)
    pane &= ~(rect(340, 720, 700, 1100) | rect(1060, 820, 1300, 1010) | rect(1620, 930, 1840, 1010))   # fountain, can, pot
    lab, n = nd.label(pane)
    pane = np.isin(lab, 1 + np.nonzero(nd.sum(pane, lab, range(1, n + 1)) > 3000)[0])
    stars = small_bright(L, 30, 9, 6, pane & (YY < 700))
    leaves = soft(nd.binary_dilation((g > r + 6) & (g > b - 25), iterations=2), 2)
    # fountain: the falling water sheets
    falls = [dict(x=446, y=788, w=10, h=50), dict(x=531, y=788, w=12, h=50), dict(x=413, y=850, w=10, h=100),
             dict(x=556, y=845, w=24, h=105), dict(x=365, y=955, w=20, h=115), dict(x=606, y=960, w=44, h=160)]
    sheets = np.zeros((H, W), bool)
    for f in falls: sheets |= rect(f['x'], f['y'], f['x'] + f['w'], f['y'] + f['h'])
    water = soft(sheets & (b > 120) & (b > r + 10), 1)
    basin = ((XX - 640) / 175) ** 2 + ((YY - 1120) / 22) ** 2 < 1
    PX, PY = 0, 0

    def post(bg, scene):
        m = Image.fromarray((soft(pane, 1) * 255).astype(np.uint8))
        return {'panes.png': Image.merge('RGBA', [m.point(lambda v: 255)] * 3 + [m])}

    bulbs = [(336, 14), (379, 45), (478, 141), (593, 221), (670, 261), (849, 364), (910, 400), (1011, 430), (1119, 451),
             (1222, 462), (1350, 461), (1454, 449), (1561, 427), (1656, 399), (1746, 361), (1816, 324), (1901, 275),
             (1970, 220), (2059, 144), (2146, 61), (15, 97), (2533, 99), (458, 429)]
    return dict(
        title='Mocha Greenhouse', src=src, recolor=V_VIVID, blend=0.45, post=post,
        mask=dict(r=water, g=leaves * 0.2, a=band(1250, 1440, 120) * 0.7),
        scene=dict(amp=dict(water=1.5, sky=1, fog=0.3), fall=1.3, skyFlow=dict(speed=0.6), fog=dict(color='lavender', speed=0.8), effects=[
            # condensation on the panes: drops only, now and then one runs down
            dict(type='rain', mask='panes.png', x=PX, y=PY, count=0, drops=160),
            dict(type='stars', points=stars, color='lavender', scale=0.7, alpha=0.8),
            dict(type='glows', items=[dict(x=1856, y=160, r=260, color='lavender', speed=0.2, alpha=0.18)]),
            # moonlight falling in from the upper right
            dict(type='rays', items=[
                dict(x0=1700, w0=110, x1=1150, w1=330, y0=170, y1=1150, color='lavender', alpha=0.07, speed=0.2, sway=20),
                dict(x0=1560, w0=60, x1=1000, w1=200, y0=230, y1=1100, color='text', alpha=0.05, speed=0.27, sway=15)]),
            dict(type='waterfall', falls=falls, mist=dict(x0=600, x1=660, y=1118, count=8, color='sky')),
            dict(type='ripples', points=sample(basin & (XX > 560) & (XX < 720), 40, 4), every=[0.8, 2], size=40, squash=0.2, color='sky', alpha=0.4),
            dict(type='glints', points=sample(basin, 300, 5), colors=['sky', 'text'], count=14, size=14, alpha=0.5),
            dict(type='glows', items=[
                dict(x=1338, y=925, r=70, color='peach', speed=1.2, flicker=0.35, alpha=0.6),
                dict(x=1338, y=940, r=260, color='peach', speed=0.9, flicker=0.2, alpha=0.16)]),
            dict(type='glows', items=[dict(x=x, y=y, r=34, color='yellow' if i % 3 else 'peach', speed=0.6 + (i * 0.37) % 0.9, flicker=0.12, alpha=0.5)
                                      for i, (x, y) in enumerate(bulbs)]),
            # fireflies among the leaves and dust in the moonlight
            dict(type='motes', x0=60, x1=2500, y0=500, y1=1350, count=34, colors=['yellow', 'yellow', 'green', 'peach'], core=True, coreR=2.5),
            dict(type='motes', x0=1050, x1=1650, y0=350, y1=1000, count=14, colors=['lavender', 'text'], sizes=[3, 6], alpha=0.35)]))


def mushrooms():
    # source: made with the local generator (FLUX.2, 2560x1440), no upscaling needed
    src = TODO / 'mushrooms.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    BLEND = 0.35
    teal = (L > 140) & (g > r + 30) & (b > r + 30)
    pink = (L > 150) & (r > g + 15) & (r > 110)
    # the glowing mushrooms, left to right; a wave of light runs through them (phase grows to the right)
    SHROOMS = [  # name, region, colour, glow centre + radius, spores (x, y, spread)
        ('m4', rect(350, 650, 440, 760), 'teal', (392, 700, 90), None),
        ('m1', rect(350, 170, 860, 920), 'teal', (600, 430, 430), (560, 430, 190)),
        ('m2', rect(650, 525, 990, 960), 'teal', (815, 660, 270), (815, 660, 110)),
        ('m3', rect(905, 680, 1100, 960), 'teal', (1005, 735, 150), (1005, 735, 55)),
        ('m6', rect(1830, 700, 2080, 1085), 'pink', (1965, 820, 270), (1965, 830, 100)),
        ('m5', rect(1880, 390, 2215, 700) | rect(2080, 700, 2215, 1085), 'pink', (2040, 560, 390), (2040, 580, 130))]
    SPEED = 0.55
    masks_ = {n: nd.binary_dilation(reg & (teal if c == 'teal' else pink), iterations=2) for n, reg, c, _, _ in SHROOMS}
    boxes = {}
    for n, m in masks_.items():
        ys, xs = np.nonzero(m); boxes[n] = (int(xs.min()) - 6, int(ys.min()) - 6, int(xs.max()) + 7, int(ys.max()) + 7)

    def post(bg, scene):
        out = {}
        for n, m in masks_.items():   # a brightened copy of each mushroom, faded in and out over it
            x0, y0, x1, y1 = boxes[n]
            al = soft(m, 2)[y0:y1, x0:x1]
            lit = bg[y0:y1, x0:x1] + (255 - bg[y0:y1, x0:x1]) * 0.5
            out[f'{n}.png'] = Image.fromarray(np.dstack([lit, al * 255]).clip(0, 255).astype(np.uint8))
        m = Image.fromarray((soft(sky, 0.8)[:480] * 255).astype(np.uint8))
        out['sky.png'] = Image.merge('RGBA', [m.point(lambda v: 255)] * 3 + [m])   # open sky: stars and bats are cut to it
        return out

    # the stream lies still; raindrops ring on it. Its banks (y, x), top to bottom, and the two stones in it bound
    # the open water, and every drop's ring stays small enough never to touch a bank or a stone
    stones = ((XX - 1132) / 125) ** 2 + ((YY - 1302) / 50) ** 2 < 1
    stones |= ((XX - 1197) / 62) ** 2 + ((YY - 1133) / 26) ** 2 < 1
    BANK_L = [[935, 1235], [947, 1220], [1000, 1207], [1053, 1153], [1107, 1047], [1173, 913], [1253, 880], [1440, 867]]
    BANK_R = [[935, 1345], [953, 1353], [1053, 1433], [1120, 1447], [1187, 1513], [1240, 1620], [1293, 1727], [1360, 1753],
              [1440, 1780]]
    banks = poly([(x, y) for y, x in BANK_L] + [(x, y) for y, x in BANK_R[::-1]])
    open_water = nd.binary_erosion(banks, iterations=10) & ~nd.binary_dilation(stones, iterations=6)
    SQUASH, RING, Y_FAR, Y_NEAR = 0.26, 30, 935, 1440
    # room for a ring at each point: the distance to the nearest bank or stone, measured with the ring's own flattening
    room = nd.distance_transform_edt(open_water, sampling=(1 / SQUASH, 1)) - 3
    drops = [[x, y, round(float(room[y, x]), 1)] for x, y in sample(open_water & (room >= 6), 500, 12)]
    # ferns sway, more towards their tips
    zones = rect(0, 880, 540, H) | rect(0, 470, 90, 700) | rect(2080, 900, W, H) | rect(840, 720, 970, 950) | rect(1120, 720, 1280, 870)
    ferns = nd.binary_dilation(nd.binary_opening(zones & (g > r + 46) & (L > 55) & (L < 140), iterations=1), iterations=4)   # leaves, not the floor
    glow = teal | pink
    # the night sky between the trunks (the paler distant trunks count too: bats may pass in front of them)
    sky_ = (L > 33) & (L < 90) & (b > r + 25) & (YY < 760)
    lab_, _ = nd.label(sky_)
    sky = nd.binary_opening(nd.binary_fill_holes(np.isin(lab_, np.unique(lab_[:30][lab_[:30] > 0]))), iterations=3)
    clear = nd.binary_erosion(sky & (L > 46), iterations=6) & (YY < 430)     # open sky only: no stars on the far trunks
    # the ferns on the right are dark on dark: a soft zone is enough (the warp shows only at their outlines),
    # kept clear of the pink mushrooms so their edges stay still
    rferns = soft(rect(2150, 930, W, H) & ~nd.binary_dilation(glow, iterations=25), 25)
    ferns = np.maximum(soft(ferns, 3), rferns) * np.clip((H - YY) / 420, 0.2, 1)
    mist = band(610, 900, 120) * (1 - soft(nd.binary_dilation(glow, iterations=10), 10)) * 0.6
    flowers = [(570, 1240, 'white'), (620, 1260, 'teal'), (664, 1188, 'teal'), (778, 1141, 'teal'), (878, 1093, 'rosewater'),
               (1009, 1024, 'teal'), (1279, 1028, 'teal'), (1653, 960, 'teal'), (1761, 1078, 'pink'), (1954, 1261, 'pink')]
    ph = lambda i: round(i * 0.9, 2)
    effects = []
    for i, (n, reg, c, (gx, gy, gr), spore) in enumerate(SHROOMS):
        x0, y0, _, _ = boxes[n]
        effects.append(dict(type='pulse', src=f'{n}.png', x=x0, y=y0, min=0, max=0.38, speed=SPEED, ph=ph(i)))
        effects.append(dict(type='glows', items=[dict(x=gx, y=gy, r=gr, color=c, speed=SPEED, ph=ph(i), alpha=0.16)]))
        if spore:
            sx, sy, sp = spore
            effects.append(dict(type='embers', x=sx, y=sy, spread=sp, rate=2.2, rise=16, size=6, alpha=0.85, twinkle=2.5, life=[3.5, 7],
                                colors=['teal', 'teal', 'sky'] if c == 'teal' else ['pink', 'pink', 'mauve']))
    return dict(
        title='Mocha Mushrooms', src=src, recolor=V_VIVID, blend=BLEND, post=post,
        mask=dict(g=ferns * 0.3, a=mist),
        scene=dict(skyMask=dict(src='sky.png', y=0), amp=dict(sky=1, fog=0.4), skyFlow=dict(speed=1.2, scale=1.3),
                   fog=dict(color='lavender', speed=0.6), effects=effects + [
            dict(type='glows', items=[dict(x=x, y=y, r=34, color=c, speed=0.5 + (i * 0.23) % 0.6, alpha=0.45) for i, (x, y, c) in enumerate(flowers)]),
            dict(type='glows', items=[dict(x=1010, y=1217, r=70, color='teal', speed=0.5, ph=ph(3), alpha=0.25),
                                      dict(x=1712, y=1318, r=60, color='pink', speed=0.5, ph=ph(5), alpha=0.25)]),
            # raindrops ringing on the still stream (rings smaller further away, and never reaching a bank or a stone)
            dict(type='ripples', points=drops, every=[0.08, 0.22], persp=[Y_FAR, Y_NEAR], life=[1, 1.6], size=RING, squash=SQUASH,
                 width=1.6, color='sky', shade='crust', alpha=0.7),
            dict(type='motes', x0=880, x1=1750, y0=820, y1=1220, count=16, colors=['teal', 'sky', 'pink', 'green'], core=True, coreR=2, sizes=[6, 12], alpha=0.6),
            dict(type='motes', x0=100, x1=2450, y0=300, y1=1000, count=14, colors=['teal', 'lavender', 'pink'], sizes=[3, 6], alpha=0.4),
            dict(type='stars', layer='sky', points=[[x, y, 2] for x, y in sample(clear, 70, 13)], color='lavender', scale=0.6, alpha=0.8, spMin=0.3),
            dict(type='shootingStar', layer='sky', x0=1150, x1=1600, y0=40, y1=220, every=[25, 70], color='lavender'),
            dict(type='flyby', layer='sky', every=[18, 45], y0=110, y1=370, speed=180, size=1.4, color='crust', alpha=0.9),
            # fireflies: soft points of light hovering over the forest floor and between the trunks
            dict(type='motes', x0=60, x1=2500, y0=760, y1=1380, count=26, colors=['yellow', 'yellow', 'green', 'peach'], core=True, coreR=1.8,
                 sizes=[8, 15], ax=[25, 70], ay=[15, 45], alpha=0.55)]))


def sky_layer(sky, y1):
    """The open sky as a white alpha mask (rows 0..y1): stars, bats and shooting stars are cut to it."""
    m = Image.fromarray((soft(sky, 0.8)[:y1] * 255).astype(np.uint8))
    return Image.merge('RGBA', [m.point(lambda v: 255)] * 3 + [m])


def canal():
    # source: made with the local generator (FLUX.3 klein, 2560x1440), no upscaling needed
    src = TODO / 'canal.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # the canal: below the left quay wall, the bridge's foot and the right quay wall (traced on the picture)
    banks = poly([(0, 1322), (400, 1240), (800, 1135), (1000, 1002), (1127, 935), (1300, 947), (1833, 947), (1833, 1000),
                  (2000, 1074), (2200, 1160), (2400, 1246), (2560, 1316), (2560, H), (0, H)])
    water = nd.binary_erosion(banks, iterations=4)
    # the night sky (dark blue-violet, reaching the top edge) and the willows' hanging leaves
    sky_ = (L < 70) & (b > r + 8) & (YY < 900)
    lab, _ = nd.label(sky_)
    sky = nd.binary_opening(nd.binary_fill_holes(np.isin(lab, np.unique(lab[:20][lab[:20] > 0]))), iterations=2)
    clear = nd.binary_erosion(sky, iterations=10)
    zones = rect(1650, 170, 2230, 1000) | rect(930, 450, 1200, 960) | rect(2230, 700, 2480, 900)
    leaves = nd.binary_closing(nd.binary_dilation(zones & (g > r + 4) & (g > b), iterations=3), iterations=4)
    willow = soft(leaves, 3) * np.clip((YY - 180) / 400, 0.25, 1) * (1 - soft(water, 2))
    # lit windows: small warm panes (the lamp-lit walls are warm too, but large and paler)
    warm = (r > g + 45) & (L > 120) & (YY < 1000) & ~banks
    lab, n = nd.label(warm)
    sizes = nd.sum(warm, lab, range(1, n + 1))
    panes = np.isin(lab, 1 + np.nonzero((sizes > 40) & (sizes < 6000))[0])
    lamps = [(270, 738), (437, 752), (590, 745), (672, 760), (722, 755), (948, 795), (1195, 805), (1320, 775), (1442, 760),
             (1603, 765), (2058, 755), (2188, 758), (2385, 742)]
    # where the lamps' reflections lie in the water (bright warm streaks): glints sparkle there
    refl = water & (r > g + 25) & (L > 90)
    drops = sample(nd.binary_erosion(water, iterations=30) & (YY > 1010), 300, 3)

    def post(bg, scene):
        return {'sky.png': sky_layer(sky, 900)}

    return dict(
        title='Mocha Canal', src=src, recolor=V_VIVID, blend=0.3, post=post,
        mask=dict(r=soft(water, 2), g=willow * 0.22,
                  a=soft(water, 30) * band(980, 1440, 120) * 0.45),
        scene=dict(skyMask=dict(src='sky.png', y=0), amp=dict(water=1.1, sky=1, lights=1.2, fog=0.5), sparkle=0.5, lightCell=10,
                   skyFlow=dict(speed=0.9), fog=dict(color='lavender', speed=0.5), effects=[
            dict(type='stars', layer='sky', points=[[x, y, 2] for x, y in sample(clear & (YY < 700), 90, 7)], color='lavender', scale=0.6,
                 alpha=0.8, spMin=0.3),
            dict(type='shootingStar', layer='sky', x0=900, x1=1700, y0=40, y1=260, every=[25, 70], color='lavender'),
            dict(type='flyby', layer='sky', every=[20, 50], y0=80, y1=420, speed=170, size=1.3, color='crust', alpha=0.9),
            dict(type='smoke', x=45, y=60, color='overlay2', rise=12, drift=-6, rate=2, alpha=0.1, size=1.4, wobble=6),
            dict(type='smoke', x=660, y=262, color='overlay2', rise=11, drift=-6, rate=2, alpha=0.09, size=1.2, wobble=6),
            dict(type='smoke', x=2450, y=195, color='overlay2', rise=12, drift=-7, rate=2, alpha=0.1, size=1.4, wobble=6),
            dict(type='glows', items=[dict(x=x, y=y, r=46, color='peach', speed=0.8 + (i * 0.31) % 0.7, flicker=0.25, alpha=0.5)
                                      for i, (x, y) in enumerate(lamps)] +
                                     [dict(x=x, y=y + 30, r=150, color='peach', speed=0.6 + (i * 0.23) % 0.5, alpha=0.12)
                                      for i, (x, y) in enumerate(lamps)]),
            # the drain spout trickling into the canal
            dict(type='waterfall', falls=[dict(x=1033, y=950, w=9, h=58)], mist=dict(x0=1028, x1=1046, y=1010, count=5, color='lavender')),
            dict(type='ripples', points=[[1037, 1014]], every=[0.6, 1.2], size=26, squash=0.25, color='lavender', alpha=0.35, life=[1.2, 2]),
            # now and then a fish or a drop rings on the calm water, and the lamps' reflections sparkle
            dict(type='ripples', points=drops, every=[3, 8], persp=[960, 1440], size=60, squash=0.22, color='lavender', shade='crust', alpha=0.45),
            dict(type='glints', points=sample(refl, 400, 5), colors=['peach', 'yellow', 'rosewater'], count=24, size=16, alpha=0.6),
            # fireflies around the willows and over the water
            dict(type='motes', x0=900, x1=2300, y0=600, y1=1150, count=22, colors=['yellow', 'yellow', 'green', 'peach'], core=True, coreR=1.8,
                 sizes=[7, 13], ax=[25, 70], ay=[15, 40], alpha=0.55)]))


def fjord():
    # source: ChatGPT photo (1672x941), upscaled with upscale.py; stars and everything moving are added here
    src = TODO / 'fjord.png'
    a, L = load(src)
    AX = 805   # the water's mirror line (found by matching the mountains with their reflection)
    # the open sky: smooth pixels connected to the top edge (the silhouettes' edges cut it off cleanly)
    g = sum(nd.gaussian_gradient_magnitude(a[..., c], 1.5) for c in range(3))
    lab, _ = nd.label((g < 6) & (YY < AX))
    sky = nd.binary_opening(nd.binary_fill_holes(np.isin(lab, np.unique(lab[:5][lab[:5] > 0]))), iterations=2)
    island = rect(1030, 780, 2070, 856)
    water = (YY >= AX + 7) & ~island
    # the sky as the still water mirrors it: stars shine in it a second time
    refl = np.zeros_like(sky)
    refl[AX:] = sky[AX - 1::-1][:H - AX]
    refl &= water
    clear = nd.binary_erosion(sky, iterations=12)
    hi = sample(clear & (YY < 420), 190, 7)
    lo = sample(clear & (YY >= 420) & (YY < 640), 45, 8)
    rng = np.random.default_rng(3)
    stars = [[x, y, int(rng.choice([1, 2, 2, 3, 4]))] for x, y in hi + lo]
    mirrored = [[x, 2 * AX - y, s] for x, y, s in stars if 2 * AX - y < H]
    calm = nd.binary_erosion(water, iterations=25) & ~nd.binary_dilation(island, iterations=60)
    glow = calm & rect(880, AX, 1180, 1060)   # the afterglow's warm path on the water

    def post(bg, scene):
        return {'sky.png': sky_layer(sky | refl, H)}

    return dict(
        title='Mocha Fjord', src=src, recolor=V_SOFT, blend=0.25, post=post,
        # mirror-calm water: no pixel warping; a breath of mist lies along the waterline
        mask=dict(a=band(780, 850, 45) * 0.5),
        scene=dict(skyMask=dict(src='sky.png', y=0), amp=dict(fog=0.35), fog=dict(color='lavender', speed=0.35), effects=[
            dict(type='stars', layer='sky', points=stars, color='lavender', scale=0.75, alpha=1.3, spMin=0.3),
            dict(type='stars', layer='sky', points=mirrored, color='lavender', scale=0.7, alpha=0.7, spMin=0.3),
            dict(type='shootingStar', layer='sky', x0=300, x1=2200, y0=40, y1=380, every=[25, 70], color='rosewater'),
            dict(type='glows', items=[dict(x=1110, y=745, r=320, color='peach', speed=0.2, alpha=0.12),
                                      dict(x=1110, y=880, r=220, color='peach', speed=0.2, alpha=0.08)]),
            # now and then a fish rings the still water; faint glints where the afterglow lies on it
            dict(type='ripples', points=sample(calm & (YY > 900), 40, 5), every=[4, 10], persp=[AX, H], size=60, squash=0.2,
                 color='lavender', shade='crust', alpha=0.35),
            dict(type='glints', points=sample(glow, 300, 4), colors=['peach', 'rosewater'], count=10, size=10, alpha=0.45),
            dict(type='glints', points=sample(calm, 600, 6), colors=['lavender', 'text'], count=14, size=9, alpha=0.3)]))


def forge():
    # source: made with the local generator (FLUX.3 klein, 2560x1440), no upscaling needed
    src = TODO / 'forge.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # molten lava and the furnace fires: bright, strongly orange
    hot = (r > 200) & (r > g + 60) & (b < 120)
    hot = nd.binary_opening(hot, iterations=1)
    lab, n = nd.label(hot)
    hot = np.isin(lab, 1 + np.nonzero(nd.sum(hot, lab, range(1, n + 1)) > 60)[0])
    lava = hot & (YY > 900) & ~(rect(0, 720, 1300, 1050) | rect(1990, 720, 2400, 1050))   # the channels and the falls into the chasm
    fires = hot & ~lava
    # the teal crystals
    teal = (g > r + 2) & (b > r - 5) & (L > 35)        # grey-teal, while all the stone leans red
    teal = nd.binary_opening(teal, iterations=1)
    lab, n = nd.label(teal)
    teal = np.isin(lab, 1 + np.nonzero(nd.sum(teal, lab, range(1, n + 1)) > 150)[0])
    CRYST = [('c1', rect(0, 90, 260, 500)), ('c2', rect(0, 760, 200, 1100)), ('c3', rect(350, 720, 640, 920)),
             ('c4', rect(740, 620, 880, 870)), ('c5', rect(2140, 340, 2260, 590)), ('c6', rect(2340, 450, 2480, 620)),
             ('c7', rect(2270, 640, 2560, 1290)), ('c8', rect(1460, 720, 1550, 820)), ('c9', rect(1220, 650, 1300, 770))]
    cmasks = {n_: nd.binary_fill_holes(nd.binary_dilation(reg & teal, iterations=1)) for n_, reg in CRYST}
    cmasks = {k: v for k, v in cmasks.items() if v.sum() > 200}
    boxes = {}
    for k, m in cmasks.items():
        ys, xs = np.nonzero(m); boxes[k] = (max(int(xs.min()) - 4, 0), max(int(ys.min()) - 4, 0), min(int(xs.max()) + 5, W), min(int(ys.max()) + 5, H))

    def post(bg, scene):
        out = {}
        for k, m in cmasks.items():
            x0, y0, x1, y1 = boxes[k]
            al = soft(m, 1.5)[y0:y1, x0:x1]
            lit = bg[y0:y1, x0:x1] + (255 - bg[y0:y1, x0:x1]) * 0.45
            out[f'{k}.png'] = Image.fromarray(np.dstack([lit, al * 255]).clip(0, 255).astype(np.uint8))
        return out

    lpts = sample(nd.binary_erosion(lava, iterations=2), 60, 4)
    furnaces = [(270, 930, 150), (930, 820, 70), (2190, 900, 190), (2070, 820, 60), (1300, 790, 30), (1550, 815, 30),
                (1605, 755, 25), (1850, 745, 25), (585, 770, 40)]
    effects = []
    for i, (k, (x0, y0, _, _)) in enumerate(boxes.items()):
        effects.append(dict(type='pulse', src=f'{k}.png', x=x0, y=y0, min=0, max=0.3, speed=0.35 + (i * 0.13) % 0.3, ph=i * 1.3))
    cglow = [dict(x=(bx0 + bx1) // 2, y=(by0 + by1) // 2, r=max(bx1 - bx0, by1 - by0) * 0.7, color='teal', speed=0.35 + (i * 0.13) % 0.3,
                  ph=i * 1.3, alpha=0.12) for i, (bx0, by0, bx1, by1) in enumerate(boxes.values())]
    return dict(
        title='Mocha Forge', src=src, recolor=V_VIVID, blend=0.35, post=post,
        mask=dict(g=soft(nd.binary_dilation(lava, iterations=2), 2) * 0.35 + soft(nd.binary_dilation(fires, iterations=3), 3) * 0.4,
                  b=soft(lava | fires, 2) * 0.9, a=band(0, 420, 200) * 0.35),
        scene=dict(amp=dict(sky=1, lights=1.6, fog=0.5), lightCell=8, skyFlow=dict(speed=2.2, scale=1.6, shade=0.35),
                   fog=dict(color='surface0', speed=0.4), effects=effects + [
            dict(type='glows', items=cglow),
            dict(type='glows', items=[dict(x=x, y=y, r=rr, color='peach', speed=1 + (i * 0.37) % 0.8, flicker=0.4, alpha=0.4)
                                      for i, (x, y, rr) in enumerate(furnaces)] +
                                     [dict(x=x, y=y, r=rr * 2.6, color='maroon', speed=0.7 + (i * 0.29) % 0.5, flicker=0.2, alpha=0.12)
                                      for i, (x, y, rr) in enumerate(furnaces)]),
            # the throne gate's purple eye and the hall's heart glow
            dict(type='glows', items=[dict(x=1782, y=525, r=40, color='mauve', speed=0.4, alpha=0.5),
                                      dict(x=1790, y=600, r=260, color='peach', speed=0.3, alpha=0.08)]),
            # the lava glows from below along its channels
            dict(type='glows', items=[dict(x=x, y=y, r=70, color='peach', speed=0.5 + (i * 0.17) % 0.6, alpha=0.1) for i, (x, y) in enumerate(lpts[:40])]),
            # sparks rising from the furnaces and the lava
            dict(type='embers', x=270, y=880, spread=60, rate=3, rise=80, size=5),
            dict(type='embers', x=2190, y=860, spread=70, rate=3, rise=80, size=5),
            dict(type='embers', x=1450, y=1250, spread=120, rate=2, rise=60, size=5, life=[2, 4]),
            dict(type='embers', x=1950, y=1300, spread=120, rate=2, rise=60, size=5, life=[2, 4]),
            dict(type='embers', x=120, y=1350, spread=100, rate=2, rise=60, size=5, life=[2, 4]),
            # ash and dust drifting through the hall
            dict(type='motes', x0=100, x1=2450, y0=200, y1=1300, count=26, colors=['peach', 'overlay2', 'rosewater'], sizes=[2, 5], ax=[30, 80],
                 ay=[20, 60], alpha=0.35)]))


def tearoom():
    # source: made with the local generator (FLUX.3 klein, 2560x1440), no upscaling needed
    src = TODO / 'tearoom.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    GX0, GY0, GX1, GY1 = 878, 178, 1745, 1018            # the garden seen through the open shoji (inside the frame)
    view = rect(GX0, GY0, GX1, GY1)
    # the pond: dark blue water at the foot of the garden (not the grey rocks or the plants)
    pond = view & (YY > 880) & (b > r + 4) & (L < 72)
    pond |= view & (YY > 880) & (abs(XX - 1500) < 45) & (L > 72)       # the moon's bright reflection is water too
    pond = nd.binary_opening(nd.binary_closing(pond, iterations=2), iterations=2)
    lab, n = nd.label(pond)
    pond = np.isin(lab, 1 + np.nonzero(nd.sum(pond, lab, range(1, n + 1)) > 4000)[0])
    rocks = poly([(878, 868), (1175, 868), (1175, 925), (1110, 958), (960, 962), (878, 978)])           # left bank stones
    rocks |= poly([(1530, 885), (1590, 858), (1745, 858), (1745, 958), (1650, 938), (1555, 918)])        # right bank stones
    pond &= ~rocks
    # the night sky above the treetops (dark navy; not the moon, the maple or the bushes)
    sky = view & (YY < 780) & (L < 75) & (b > r) & ~((r > g + 25) | (g > r + 12))
    sky = nd.binary_opening(sky, iterations=3)
    lab, _ = nd.label(sky)
    sky = nd.binary_fill_holes(np.isin(lab, np.unique(lab[GY0 + 5][lab[GY0 + 5] > 0])))
    clear = nd.binary_erosion(sky, iterations=12) & ~(((XX - 1555) / 200) ** 2 + ((YY - 368) / 200) ** 2 < 1)
    # the maple and the small tree on the right sway a little
    maple = view & rect(872, 330, 1330, 760) & (r > g + 25) & (L > 50)
    bush = view & rect(1580, 500, 1745, 760) & (g > r + 8)
    trees = soft(nd.binary_closing(nd.binary_dilation(maple | bush, iterations=3), iterations=4), 3) * np.clip((780 - YY) / 300, 0.2, 1)
    open_water = nd.binary_erosion(pond, iterations=14)
    SQUASH = 0.22
    room = nd.distance_transform_edt(pond, sampling=(1 / SQUASH, 1)) - 3
    drops = [[x, y, round(float(min(room[y, x], 40)), 1)] for x, y in sample(open_water & (room >= 8), 300, 9)]
    moonpath = pond & (abs(XX - 1500) < 40)

    def post(bg, scene):
        return {'sky.png': sky_layer(sky, 800)}

    return dict(
        title='Mocha Tearoom', src=src, recolor=V_VIVID, blend=0.35 + 0.5 * soft(nd.binary_dilation(maple, iterations=4), 4), post=post,
        mask=dict(r=soft(pond, 1.5), g=trees * 0.16, a=soft(pond, 8) * 0.5),
        scene=dict(skyMask=dict(src='sky.png', y=0), amp=dict(water=0.9, sky=1, fog=0.5), sparkle=0.6, skyFlow=dict(speed=0.8),
                   fog=dict(color='lavender', speed=0.5), effects=[
            dict(type='stars', layer='sky', points=[[x, y, 2] for x, y in sample(clear, 30, 5)], color='lavender', scale=0.5, alpha=0.7, spMin=0.3),
            dict(type='shootingStar', layer='sky', x0=950, x1=1400, y0=200, y1=320, every=[30, 80], color='lavender'),
            dict(type='glows', items=[dict(x=1555, y=368, r=230, color='lavender', speed=0.15, alpha=0.18)]),
            # rings now and then on the pond, the moon's reflection glittering
            dict(type='ripples', points=drops, every=[3, 9], size=40, squash=SQUASH, color='lavender', shade='crust', alpha=0.45),
            dict(type='glints', points=sample(moonpath, 200, 4), colors=['text', 'white', 'lavender'], count=14, size=18, alpha=0.6),
            # maple leaves letting go and drifting down into the garden
            dict(type='leaves', x0=900, x1=1300, y0=380, y1=700, fall=320, count=5, every=[2, 8], speed=26, sway=24, drift=6,
                 size=6, colors=['red', 'maroon', 'peach'], alpha=0.85, clip=[GX0, GY0, GX1, GY1]),
            # the stone lantern in the garden and the paper lantern in the room
            dict(type='glows', items=[dict(x=1491, y=768, r=26, color='peach', speed=0.9, flicker=0.3, alpha=0.6),
                                      dict(x=1491, y=775, r=80, color='peach', speed=0.7, flicker=0.2, alpha=0.15)]),
            dict(type='glows', items=[dict(x=723, y=1060, r=90, color='peach', speed=0.8, flicker=0.25, alpha=0.35),
                                      dict(x=723, y=1110, r=360, color='peach', speed=0.6, flicker=0.15, alpha=0.1)]),
            # steam from the tea cup
            dict(type='smoke', x=1432, y=1088, color='text', rise=12, drift=2, rate=2.5, alpha=0.06, size=0.8, wobble=5, life=[3, 5]),
            # fireflies in the garden
            dict(type='motes', x0=980, x1=1650, y0=700, y1=940, count=10, colors=['yellow', 'green', 'yellow'], core=True, coreR=1.6,
                 sizes=[6, 11], ax=[20, 50], ay=[10, 30], alpha=0.5)]))


def airship():
    # source: made with the local generator (FLUX.3 klein, 2560x1440), no upscaling needed
    src = TODO / 'airship.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # everything seen through the windows: sky and cloud sea are blue-lavender, the cabin's wood is red-brown
    out = (b > r + 2) & (YY < 1050) & ~(rect(265, 55, 350, 205) | rect(178, 195, 442, 490))   # (not the lantern)
    out = nd.binary_opening(out, iterations=3)
    lab, n = nd.label(out)
    out = nd.binary_fill_holes(np.isin(lab, 1 + np.nonzero(nd.sum(out, lab, range(1, n + 1)) > 30000)[0]))
    HORIZON = 600
    islands = (rect(150, 615, 385, 690) | rect(1015, 575, 1350, 665) | rect(1400, 605, 1520, 645) | rect(2025, 625, 2510, 750)) & (L < 120) & ~(b > r + 25)
    islands = nd.binary_dilation(nd.binary_fill_holes(nd.binary_closing(islands, iterations=3)), iterations=3)
    sea = out & (YY > HORIZON - 10) & ~islands
    # the brass wheel keeps its gold (the palette mapping would turn it a dull pink)
    brass = rect(370, 890, 1240, H) & (r > b + 40) & (g > b + 20) & (L > 60)
    clear = nd.binary_erosion(out & (YY < HORIZON - 60), iterations=12) & ~(((XX - 1848) / 210) ** 2 + ((YY - 392) / 210) ** 2 < 1)

    def post(bg, scene):
        return {'sky.png': sky_layer(out, 1060)}

    return dict(
        title='Mocha Airship', src=src, recolor=V_VIVID, blend=0.3 + 0.45 * soft(nd.binary_dilation(brass, iterations=2), 3), post=post,
        mask=dict(g=soft(sea, 4) * np.clip((YY - HORIZON + 10) / 250, 0, 1) * 0.9,
                  a=soft(out, 6) * band(HORIZON + 20, HORIZON + 160, 70) * 0.5),
        scene=dict(skyMask=dict(src='sky.png', y=0), amp=dict(sky=1, fog=0.6), skyFlow=dict(speed=1.4, scale=0.8, shade=0.4),
                   fog=dict(color='lavender', speed=0.8), effects=[
            dict(type='stars', layer='sky', points=[[x, y, 2] for x, y in sample(clear, 70, 11)], color='lavender', scale=0.6, alpha=0.8, spMin=0.3),
            dict(type='shootingStar', layer='sky', x0=1000, x1=2300, y0=180, y1=420, every=[25, 70], color='lavender'),
            dict(type='glows', items=[dict(x=1848, y=392, r=260, color='lavender', speed=0.15, alpha=0.2)]),
            # thin cloud streaks drifting high over the sea, and now and then another ship's lights far away
            dict(type='streakClouds', layer='sky', count=8, y0=220, y1=560, speed=0.8, colors=['lavender', 'overlay2', 'rosewater']),
            dict(type='plane', layer='sky', y=470, speed=10, dir=-1),
            # the cloud sea's mist rolling past the islands
            dict(type='haze', x0=-300, x1=2600, y0=HORIZON + 30, y1=HORIZON + 200, count=7, w=520, h=60, color='text', alpha=0.12, speed=10),
            # the cabin lantern
            dict(type='glows', items=[dict(x=305, y=400, r=60, color='peach', speed=1.0, flicker=0.35, alpha=0.6),
                                      dict(x=305, y=380, r=260, color='peach', speed=0.8, flicker=0.2, alpha=0.14)]),
            dict(type='motes', x0=150, x1=1400, y0=300, y1=1300, count=10, colors=['peach', 'rosewater'], sizes=[2, 4], ax=[20, 60], ay=[15, 40], alpha=0.3)]))


def bookshop():
    # source: made with ChatGPT, then upscaled with `upscale.py bookshop.png bookshop_2560.png`
    src = TODO / 'bookshop_2560.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # the shop window's glass, minus its dark bars and everything standing on the sill in front of it
    win = poly([(1495, 45), (1720, 0), (2406, 0), (2406, 936), (1495, 936)])
    topbar = np.abs(YY - (178 - 0.19 * (XX - 1800)) - 9) < 13        # the upper cross bar runs in perspective
    bars = rect(1619, 0, 1642, H) | rect(1967, 0, 1991, H) | rect(2191, 0, 2216, H) | rect(0, 706, W, 728) | topbar
    # the sleeping cat: warm brown or bright fur against the blue-dark street, smoothed to its hull
    cat = rect(1600, 795, 1930, 940) & ((r > b + 12) | (L > 120))
    cat = nd.binary_opening(nd.binary_closing(cat, iterations=3), iterations=5)
    cat = nd.binary_closing(cat, iterations=6) & ~rect(1600, 795, 1645, 835)    # (not the bar's warm rim above it)
    lab, n = nd.label(cat)
    cat = nd.binary_fill_holes(lab == 1 + int(np.argmax(nd.sum(cat, lab, range(1, n + 1)))))
    pts = np.argwhere(cat)[:, ::-1]
    cat = poly(pts[ConvexHull(pts).vertices]) & ~poly([(1590, 780), (1700, 780), (1590, 865)])
    CX, CY, CX1, CY1 = 1595, 785, 1935, 945
    books = rect(1395, 840, 1595, 950)
    # the hydrangeas (mauve blooms, green leaves) and the vase in the right pane
    fl = rect(2250, 580, 2520, 1010) & ((((r > g + 20) & (b > g + 15)) | ((g > b + 6) & (g > r - 5))) & (YY < 800)
                                        | ((L > 95) & rect(2338, 805, 2470, 1010)))
    fl = nd.binary_closing(nd.binary_opening(fl, iterations=1), iterations=3)
    lab, n = nd.label(fl)
    fl = nd.binary_fill_holes(np.isin(lab, 1 + np.nonzero(nd.sum(fl, lab, range(1, n + 1)) > 3000)[0]))
    fl |= poly([(2290, 750), (2330, 700), (2406, 700), (2406, 815), (2350, 815), (2300, 790)])          # stems
    fl |= poly([(2352, 812), (2406, 812), (2406, 936), (2336, 936), (2338, 880)])                      # vase
    glass = win & ~bars & ~cat & ~books & ~fl
    GX, GY, GX1, GY1 = 1490, 0, 2410, 940               # the glass mask for the rain is stored cropped to this box
    # the wet cobblestones: rings where drops land, kept off the bars, cat and vase
    street = glass & (YY > 735)
    SQUASH = 0.25
    room = nd.distance_transform_edt(street, sampling=(1 / SQUASH, 1)) - 3
    drops = [[x, y, round(float(min(room[y, x], 26)), 1)] for x, y in sample(street & (room >= 6), 260, 13)]
    lamppath = street & (abs(XX - 2085) < 45)
    # green leaves keep a little of their colour (the palette mapping turns them grey)
    leaves = (g > r + 4) & (g > b + 4) & ~win

    def post(bg, scene):
        gm = Image.fromarray((soft(glass, 0.8)[GY:GY1, GX:GX1] * 255).astype(np.uint8))
        catm = soft(cat, 1.5)[CY:CY1, CX:CX1]
        return {'glass.png': Image.merge('RGBA', [gm.point(lambda v: 255)] * 3 + [gm]),
                'cat.png': Image.fromarray(np.dstack([bg[CY:CY1, CX:CX1], catm * 255]).astype(np.uint8))}

    return dict(
        title='Mocha Bookshop', src=src, recolor=V_VIVID, blend=0.3 * soft(nd.binary_dilation(leaves, iterations=2), 3), post=post,
        mask=dict(a=soft(glass, 3) * band(560, 700, 80) * 0.6),
        scene=dict(amp=dict(fog=0.5), fog=dict(color='lavender', speed=0.6), effects=[
            # drops landing in the puddles, the lamp's reflection glittering
            dict(type='ripples', points=drops, every=[0.2, 0.8], size=26, squash=SQUASH, color='lavender', shade='crust', alpha=0.4),
            dict(type='glints', points=sample(lamppath, 200, 5), colors=['peach', 'yellow', 'rosewater'], count=12, size=14, alpha=0.55),
            # rain behind the glass and drops running down it
            dict(type='rain', mask='glass.png', x=GX, y=GY, count=240, len=44, speed=950, slant=0.08, color='lavender', alpha=0.25, drops=90),
            dict(type='breathe', src='cat.png', x=CX, y=CY, amount=0.012, speed=1.5),
            # the street lamp and the lit windows across the street
            dict(type='glows', items=[dict(x=2082, y=245, r=60, color='peach', speed=0.6, flicker=0.15, alpha=0.5),
                                      dict(x=2082, y=260, r=200, color='peach', speed=0.4, alpha=0.15)]),
            dict(type='glows', items=[dict(x=x, y=y, r=rr, color='peach', speed=sp, flicker=0.3, alpha=0.18) for x, y, rr, sp in
                                      [(1685, 350, 110, 0.9), (1860, 380, 80, 1.2), (2330, 490, 110, 0.8)]]),
            # the reading lamp
            dict(type='glows', items=[dict(x=1250, y=500, r=200, color='peach', speed=0.35, flicker=0.05, alpha=0.22),
                                      dict(x=1250, y=620, r=520, color='peach', speed=0.25, alpha=0.08)]),
            # steam from the tea and dust drifting through the lamp light
            dict(type='smoke', x=882, y=1068, color='text', rise=12, drift=2, rate=2.5, alpha=0.1, size=0.8, wobble=5, life=[3, 5]),
            dict(type='motes', x0=1050, x1=1450, y0=550, y1=1000, count=14, colors=['peach', 'yellow', 'rosewater'],
                 sizes=[3, 6], ax=[10, 30], ay=[10, 30], alpha=0.45)]))


def market():
    # source: made with ChatGPT, then upscaled with `upscale.py market.png market_2560.png`
    src = TODO / 'market_2560.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # the window's glass: the four panes between the warm wooden frame and bars (the cross bar sags a little in perspective)
    crossbar = np.abs(YY - (272 - 0.016 * (XX - 900))) < 22
    bars = rect(1066, 0, 1105, H) | rect(1455, 0, 1563, H) | rect(1957, 0, 1996, H) | crossbar
    win = rect(742, 0, 2342, 1036) & ~bars
    # what stands in front of it: the fairy-light bulbs along the top, the red cushion, the little potted fir
    bulbs = nd.binary_dilation((L > 170) & (r > b + 40) & (YY < 160), iterations=10)
    cushion = rect(700, 700, 960, 1040) & (r > b + 25)
    cushion = nd.binary_fill_holes(nd.binary_closing(nd.binary_dilation(cushion, iterations=2), iterations=6))
    # (an outline traced around its branches: no snow ever shows through the gaps between them)
    fir = nd.binary_dilation(poly([(2318, 512), (2290, 560), (2250, 620), (2195, 688), (2140, 742), (2128, 830), (2083, 878),
                                   (2066, 990), (2052, 1040), (2345, 1040), (2345, 512)]), iterations=6)
    glass = nd.binary_opening(win & ~bulbs & ~cushion & ~fir, iterations=2)
    GX, GY, GX1, GY1 = 740, 0, 2345, 1040               # the glass mask is stored cropped to this box
    # small lights out on the square (house windows, stall garlands, the tree) breathe a little
    hot = glass & (L > 150) & (r > b + 30)
    lab, _ = nd.label(hot)
    lit = np.zeros_like(hot)
    for s in nd.find_objects(lab):
        if max(s[0].stop - s[0].start, s[1].stop - s[1].start) <= 40: lit[s] = True
    # the sleeping cat, traced by hand (its grey fur is too close to the recolored cushion and seat to key out)
    cat = poly([(472, 1250), (470, 1200), (488, 1130), (535, 1072), (605, 1047), (700, 1040), (800, 1044), (848, 1062), (878, 1060), (905, 1056), (932, 1064), (950, 1100), (966, 1140), (982, 1182), (976, 1212), (945, 1237), (880, 1248), (820, 1254), (700, 1256), (600, 1254), (510, 1258)])
    CX, CY, CX1, CY1 = 460, 1030, 995, 1270
    leaves = (g > r + 4) & (g > b + 4) & ~win      # the ivy and the little fir keep some green
    bulbs_top = [(719, 65), (826, 89), (1012, 104), (1163, 52), (1932, 12), (2092, 64), (2286, 74)]
    fir_lights = [(2266, 722), (2359, 733), (2212, 755), (2386, 821), (2195, 841), (2242, 872), (2308, 913), (2162, 943),
                  (2451, 944), (2406, 979), (2221, 1009), (2341, 1032)]

    def post(bg, scene):
        gm = Image.fromarray((soft(glass, 1)[GY:GY1, GX:GX1] * 255).astype(np.uint8))
        catm = soft(cat, 1.2)[CY:CY1, CX:CX1]
        sm = Image.fromarray((soft(glass, 1)[:GY1] * 255).astype(np.uint8))   # full width: clips the chimney smoke
        return {'glass.png': Image.merge('RGBA', [gm.point(lambda v: 255)] * 3 + [gm]),
                'sky.png': Image.merge('RGBA', [sm.point(lambda v: 255)] * 3 + [sm]),
                'cat.png': Image.fromarray(np.dstack([bg[CY:CY1, CX:CX1], catm * 255]).astype(np.uint8))}

    return dict(
        title='Mocha Market', src=src, recolor=V_VIVID, blend=0.3 * soft(nd.binary_dilation(leaves, iterations=2), 3), post=post,
        mask=dict(b=soft(nd.binary_dilation(lit, iterations=1), 1) * 0.8),
        scene=dict(amp=dict(lights=1.2), lightCell=10, skyMask=dict(src='sky.png', y=0), effects=[
            # smoke from the chimneys across the square (clipped to the glass)
            *[dict(type='smoke', layer='sky', x=x, y=y, color='subtext1', rise=11, drift=6, rate=2.2, alpha=0.38, size=1.9 * k,
                   wobble=6, life=[7, 11]) for x, y, k in [(1185, 418, 0.8), (1371, 422, 0.8), (2114, 180, 1), (2292, 172, 1)]],
            # snow falling over the square, behind the glass
            dict(type='snow', mask='glass.png', x=GX, y=GY, count=320, speed=55, size=3.6, sway=16, wind=8, color='text', alpha=0.75),
            dict(type='breathe', src='cat.png', x=CX, y=CY, amount=0.012, speed=1.4),
            # fairy lights along the window and on the little fir
            dict(type='glows', items=[dict(x=x, y=y, r=48, color='peach', speed=rnd_speed(i), flicker=0.12, alpha=0.5)
                                      for i, (x, y) in enumerate(bulbs_top)]),
            dict(type='glows', items=[dict(x=x, y=y, r=26, color=('yellow', 'peach')[i % 2], speed=rnd_speed(i + 3), alpha=0.6)
                                      for i, (x, y) in enumerate(fir_lights)]),
            # the candle in its glass and the reading lamp
            dict(type='glows', items=[dict(x=2034, y=1170, r=60, color='peach', speed=1.2, flicker=0.4, alpha=0.6),
                                      dict(x=2034, y=1160, r=220, color='peach', speed=0.9, flicker=0.2, alpha=0.18)]),
            dict(type='glows', items=[dict(x=530, y=575, r=110, color='yellow', speed=0.4, alpha=0.3),
                                      dict(x=520, y=700, r=420, color='peach', speed=0.3, alpha=0.08)]),
            # the market's warm stalls and tree glow gently
            dict(type='glows', items=[dict(x=x, y=y, r=rr, color='peach', speed=sp, flicker=0.15, alpha=0.14) for x, y, rr, sp in
                                      [(1270, 860, 160, 0.7), (1890, 860, 160, 0.9), (1660, 700, 200, 0.5)]]),
            # steam from the mug and dust in the lamp light
            dict(type='smoke', x=1780, y=1108, color='text', rise=12, drift=2, rate=2.5, alpha=0.14, size=0.8, wobble=5, life=[3, 5]),
            dict(type='motes', x0=380, x1=760, y0=600, y1=1000, count=12, colors=['peach', 'yellow', 'rosewater'],
                 sizes=[3, 6], ax=[10, 30], ay=[10, 30], alpha=0.45)]))


def sanctum():
    # source: made with ChatGPT (lo-fi gothic study, Diablo mood), then upscaled with `upscale.py diablo.png diablo_2560.png`
    src = TODO / 'diablo_2560.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # the window's glass: the cool night outside (and the red horizon) between the dark brown frame and tracery
    win = rect(528, 0, 1570, 978)
    outside = ((b - g > 12) | (b > r + 5)) & win
    # what stands in front of it: candles and holders, the potion flasks, the quill and ink pot
    front = (poly([(528, 540), (600, 540), (625, 680), (700, 670), (720, 1000), (528, 1000)])
             | rect(720, 840, 1030, 1000) | poly([(1150, 800), (1270, 800), (1170, 940), (1180, 1000), (1100, 1000), (1120, 940)]))
    glass = nd.binary_closing(outside, iterations=4) & win & ~front     # closing fills the small lit windows in the town
    glass = nd.binary_opening(glass, iterations=2)
    lab, n = nd.label(glass)
    glass = np.isin(lab, 1 + np.nonzero(nd.sum(glass, lab, range(1, n + 1)) > 2000)[0])
    GX, GY, GX1, GY1 = 520, 0, 1580, 990               # the glass mask is stored cropped to this box
    # the sky above the town's silhouette (clouds drift, the red horizon breathes)
    # (per column: down to the first dark roof, spire or hill below the clouds; the drift fades out above it)
    dark = glass & (L < 52) & (YY >= 250)
    dark = nd.minimum_filter1d(dark.astype(np.uint8), 8, axis=0, origin=-3).astype(bool)
    line = nd.minimum_filter1d(np.where(dark.any(0), dark.argmax(0), H), 15)     # spires keep a little room
    sky = glass & (YY < line[None, :] - 3)
    skyfade = np.clip((line[None, :] - 3 - YY) / 120, 0, 1)
    redsky = sky & (r - g > 30)
    # the town's little lit windows breathe
    hot = win & ~front & (L > 120) & (r > b + 40)
    lab, _ = nd.label(hot)
    lit = np.zeros_like(hot)
    for s in nd.find_objects(lab):
        if max(s[0].stop - s[0].start, s[1].stop - s[1].start) <= 40: lit[s] = True
    # the glowing runes on the grimoire's pages
    runes = poly([(640, 1040), (1240, 1040), (1340, 1180), (720, 1200)]) & (r > 205) & (r > g + 105)     # (the pages are orange too, but duller)
    runes = nd.binary_dilation(runes, iterations=1)
    RX, RY, RX1, RY1 = 630, 1030, 1350, 1210
    # the fire in the hearth (flames waver)
    flames = rect(2240, 1020, 2520, 1270) & (L > 150) & (r > 200)
    # the sleeping black cat on its cushion
    cat = rect(1455, 905, 1885, 1070) & (L < 70) & ~(r > b + 25) & ~(b > r + 10)     # (not the cool glass behind it)
    cat = nd.binary_closing(nd.binary_opening(cat, iterations=2), iterations=5)
    lab, n = nd.label(cat)
    cat = nd.binary_fill_holes(lab == 1 + int(np.argmax(nd.sum(cat, lab, range(1, n + 1)))))
    CX, CY, CX1, CY1 = 1450, 900, 1890, 1075
    # the palette mapping turns the blood reds (potions, cushion, tapestry, horizon, runes) purple: keep more of them
    blood = (r > g + 45) & (r > b + 25) & (b >= g - 2)       # (true reds lean to blue; the lit orange walls do not)

    def post(bg, scene):
        gm = Image.fromarray((soft(glass, 1)[GY:GY1, GX:GX1] * 255).astype(np.uint8))
        sm = Image.fromarray((soft(glass, 1)[:GY1] * 255).astype(np.uint8))   # full width: clips the bats and the horizon
        catm = soft(cat, 1.2)[CY:CY1, CX:CX1]
        rm = soft(runes, 1.2)[RY:RY1, RX:RX1]
        rl = bg[RY:RY1, RX:RX1] + (255 - bg[RY:RY1, RX:RX1]) * np.array([0.7, 0.3, 0.2])   # glowing ember red
        hm = soft(redsky, 6)
        hl = bg + (255 - bg) * np.array([0.55, 0.2, 0.25])        # the horizon lit up red
        return {'glass.png': Image.merge('RGBA', [gm.point(lambda v: 255)] * 3 + [gm]),
                'sky.png': Image.merge('RGBA', [sm.point(lambda v: 255)] * 3 + [sm]),
                'cat.png': Image.fromarray(np.dstack([bg[CY:CY1, CX:CX1], catm * 255]).astype(np.uint8)),
                'runes.png': Image.fromarray(np.dstack([rl, rm * 255]).clip(0, 255).astype(np.uint8)),
                'hell.png': Image.fromarray(np.dstack([hl[:600], hm[:600] * 255]).clip(0, 255).astype(np.uint8))}

    potions = [(783, 975), (898, 980), (1005, 990)]
    return dict(
        title='Mocha Sanctum', src=src, recolor=V_VIVID, blend=0.3 + 0.45 * soft(blood, 3), post=post,
        mask=dict(g=nd.gaussian_filter(sky * skyfade, 3) * 0.6 + soft(nd.binary_dilation(flames, iterations=3), 3) * 0.45,
                  b=soft(nd.binary_dilation(lit, iterations=1), 1) * 0.8),
        scene=dict(amp=dict(sky=1, lights=1.3), lightCell=10, skyFlow=dict(speed=1.2, scale=1.2), skyMask=dict(src='sky.png', y=0), effects=[
            # the red glow on the horizon swells and fades, bats flit over the town now and then
            dict(type='pulse', layer='sky', src='hell.png', x=0, y=0, min=0, max=0.45, speed=0.25),
            dict(type='flyby', layer='sky', every=[14, 35], y0=150, y1=520, speed=150, size=1.3, color='crust', alpha=0.9),
            dict(type='bats', layer='sky', x=1130, y=330, rx=[50, 140], ry=[15, 50], count=3, size=0.7, color='crust', alpha=0.8),
            # rain behind the glass, drops on it, and rare lightning that lights the room
            dict(type='rain', mask='glass.png', x=GX, y=GY, count=260, len=46, speed=950, slant=0.1, color='lavender', alpha=0.28, drops=90,
                 flash=dict(every=[25, 60], color='lavender', alpha=0.4, room=0.12)),
            dict(type='breathe', src='cat.png', x=CX, y=CY, amount=0.012, speed=1.4),
            # every 30-50 s a demonic orange glimmer around the sleeping cat's eyes
            dict(type='flare', every=[30, 50], rise=0.9, hold=0.7, fall=1.6,
                 items=[dict(x=x, y=y, r=15, color='peach', alpha=0.5) for x, y in [(1762, 1017), (1804, 1031)]] +
                       [dict(x=x, y=y, r=42, color='peach', alpha=0.18) for x, y in [(1762, 1017), (1804, 1031)]]),
            # the runes in the grimoire glow and fade, the two circles shine above the pages (in step with the runes),
            # faint sparks drift up from them; the potions shimmer
            dict(type='pulse', src='runes.png', x=RX, y=RY, min=0.15, max=0.9, speed=0.6, ph=0),
            dict(type='glows', items=[dict(x=x, y=y, r=170, color='red', speed=0.6, ph=0, alpha=0.22) for x, y in [(835, 1105), (1070, 1100)]] +
                                     [dict(x=x, y=y, r=60, color='peach', speed=0.6, ph=0, alpha=0.25) for x, y in [(835, 1105), (1070, 1100)]] +
                                     [dict(x=960, y=1110, r=360, color='red', speed=0.6, ph=0, alpha=0.08)]),
            dict(type='embers', x=950, y=1115, spread=230, rate=1.5, rise=22, size=3.5, life=[2.5, 4.5], colors=['peach', 'red', 'maroon'],
                 twinkle=6, alpha=0.7),
            dict(type='glows', items=[dict(x=x, y=y, r=70, color='red', speed=rnd_speed(i), alpha=0.35) for i, (x, y) in enumerate(potions)]),
            # the two candles
            dict(type='glows', items=[dict(x=x, y=y, r=50, color='peach', speed=1.1 + i * 0.3, flicker=0.45, alpha=0.6) for i, (x, y) in
                                      enumerate([(565, 590), (673, 712)])] +
                                     [dict(x=620, y=680, r=380, color='peach', speed=0.8, flicker=0.25, alpha=0.12)]),
            # the hearth: flickering light, sparks rising
            dict(type='glows', items=[dict(x=2400, y=1200, r=180, color='peach', speed=1.3, flicker=0.5, alpha=0.4),
                                      dict(x=2350, y=1150, r=520, color='peach', speed=0.9, flicker=0.3, alpha=0.12)]),
            dict(type='embers', x=2400, y=1230, spread=70, rate=3, rise=60, size=5, life=[1, 2.2]),
            # steam from the mug, dust in the candle light
            dict(type='smoke', x=1290, y=985, color='text', rise=12, drift=2, rate=2.5, alpha=0.12, size=0.8, wobble=5, life=[3, 5]),
            dict(type='motes', x0=450, x1=900, y0=500, y1=1000, count=12, colors=['peach', 'yellow', 'rosewater'],
                 sizes=[3, 6], ax=[10, 30], ay=[10, 30], alpha=0.4)]))


# The rooms Mocha Manor drafts from, as an homage to Blue Prince: names and kinds from the game's wiki
# (blueprince.wiki.gg/wiki/Rooms), each kind in a Mocha colour. The letter is the door layout:
# D dead end, I straight through, L corner, T three doors, X four doors.
MANOR_ROOMS = dict(
    blue='Spare Room:I Rotunda:L Parlor:L Billiard Room:L Gallery:I Closet:D Walk-In Closet:D Attic:D Storeroom:D Nook:L Garage:D '
         'Music Room:L Locker Room:I Den:T Wine Cellar:D Trophy Room:L Ballroom:I Pantry:L Rumpus Room:I Vault:D Office:L '
         'Drawing Room:T Study:D Library:L Chamber of Mirrors:D The Pool:T Drafting Studio:L Sauna:D Coat Check:D Mail Room:D '
         'Freezer:D Dining Room:T Observatory:L Conference Room:T Aquarium:T Clock Tower:D Planetarium:D',
    overlay1='Utility Closet:D Boiler Room:T Pump Room:L Security:T Workshop:I Laboratory:L',                       # mechanical
    mauve="Bedroom:L Boudoir:L Guest Bedroom:D Nursery:D Servant's Quarters:D Bunk Room:D Her Ladyship's Chamber:D Master Bedroom:D",
    peach='Hallway:T West Wing Hall:T East Wing Hall:T Corridor:I Passageway:X Secret Passage:D Foyer:I Great Hall:X Vestibule:X Tunnel:I',
    green='Terrace:D Patio:L Courtyard:T Cloister:X Veranda:I Greenhouse:D Morning Room:L Secret Garden:T Solarium:D Conservatory:L',
    yellow='Commissary:L Kitchen:L Locksmith:D Showroom:I Laundry Room:D Bookshop:L The Armory:L Gift Shop:T',     # shops
    red="Lavatory:D Chapel:T Maid's Chamber:L Archives:X Gymnasium:T Darkroom:T Weight Room:X Furnace:D")


def manor_catalog():
    import re
    return [[m[1], colour, m[2]] for colour, rooms in MANOR_ROOMS.items() for m in re.finditer(r"([A-Z][A-Za-z' -]*?):([DILTX])", rooms)]


def manor():
    # source: made with ChatGPT, then upscaled with `python upscale.py manor.png manor_2560.png`
    # A rambling manor at dusk whose rooms are "drafted" anew every day (engine effect `draft`).
    src = TODO / 'manor_2560.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # the open dusk sky: clear blue-violet, reaching the top edge
    sky_ = (b > r + 30) & (b > g + 20) & (L > 55) & (YY < 760)
    lab, _ = nd.label(nd.binary_opening(sky_, iterations=2))
    sky = np.isin(lab, np.unique(lab[:6][lab[:6] > 0]))
    clear = nd.binary_erosion(sky, iterations=12)
    # the old trees' crowns left and right sway a little
    crowns = ~nd.binary_dilation(sky, iterations=2) & (L < 95) & (rect(0, 0, 640, 560) | rect(2060, 0, 2560, 600))
    crowns &= ~rect(350, 290, 640, 560) & ~rect(2060, 290, 2260, 600)      # not the lanterns and chimneys standing before them
    crowns = soft(nd.binary_opening(crowns, iterations=3), 4)
    # lit window panes (warm); the porch with its lamp is the entrance and always stays lit
    warm = nd.binary_opening((r > b + 50) & (r > 120) & (g > 70), iterations=1) & ~rect(1250, 625, 1462, 835) & (YY < 900)
    panes = nd.binary_closing(warm, iterations=5)
    lab, n = nd.label(panes)
    panes = np.isin(lab, 1 + np.nonzero(nd.sum(panes, lab, range(1, n + 1)) >= 30)[0])
    # plus the paler warm rims and reflections right around them, so no orange edge stays behind when a room is dark
    panes |= (r > b + 20) & (r > 80) & nd.binary_dilation(panes, iterations=10) & ~rect(1250, 625, 1462, 835)
    lab, _ = nd.label(panes)
    group, _ = nd.label(nd.binary_dilation(panes, iterations=14))    # panes close together are one room
    rooms = {}
    for i, s in enumerate(nd.find_objects(lab)):
        k = int(group[s][lab[s] == i + 1][0])
        rooms.setdefault(k, []).append([max(s[1].start - 5, 0), max(s[0].start - 5, 0), s[1].stop - s[1].start + 10, s[0].stop - s[0].start + 10])
    rooms = list(rooms.values())
    print('manor:', len(rooms), 'rooms with windows')
    lanterns = [(428, 495), (2146, 495)]

    def post(bg, scene):
        # lights off: the panes turn to dark glass that still shows their bars and a little of what stands behind
        Lb = (bg @ [0.299, 0.587, 0.114]) / 255
        off = np.array([18, 20, 34]) + (Lb ** 1.3)[..., None] * np.array([46, 54, 88])
        alpha = soft(nd.binary_dilation(panes, iterations=3), 1.2)
        rgba = np.dstack([off * (alpha > 0)[..., None], alpha * 255]).clip(0, 255).astype(np.uint8)
        scene['effects'].insert(0, dict(type='draft', src='windows_off.png', rooms=rooms, start=8, end=21, ical='ical.js',
                                        catalog=manor_catalog(), plan=dict(x=2314, y=830, cell=40, cols=5, rows=9)))
        # the iCal parser of Mocha Calendrier, as a small script the effect loads for the appointments
        cal = (Path(__file__).parent / 'dials' / 'calendrier.html').read_text(encoding='utf-8')
        helpers = '\n'.join(l for l in cal.splitlines() if l.startswith(('const dim=', 'const dayKey=')))
        body = cal[cal.index('// ---------- iCal'):cal.index('let EVENTS=null')]
        (ROOT / 'wallpapers' / 'animated' / 'mocha-manor' / 'ical.js').write_text(
            '(function(){\n' + helpers + '\n' + body + 'window.ICAL={parseICS,expand};\n})();\n', encoding='utf-8')
        return {'windows_off.png': Image.fromarray(rgba), 'sky.png': sky_layer(sky, 760)}

    return dict(
        title='Mocha Manor', src=src, recolor=V_VIVID, blend=0.3, post=post,
        mask=dict(g=crowns * 0.14),
        scene=dict(skyMask=dict(src='sky.png', y=0), amp=dict(sky=1), skyFlow=dict(speed=0.7), effects=[
            dict(type='stars', layer='sky', points=[[x, y, 2] for x, y in sample(clear & (YY < 520), 120, 7)], color='lavender', scale=0.6,
                 alpha=0.8, spMin=0.3),
            dict(type='clouds', layer='sky', count=5, y0=60, y1=330, speed=0.5, size=1.6, colors=['surface2', 'overlay0'], alpha=0.35),
            dict(type='shootingStar', layer='sky', x0=700, x1=1900, y0=30, y1=200, every=[40, 110], color='lavender'),
            dict(type='flyby', layer='sky', every=[25, 60], y0=60, y1=380, speed=170, size=1.3, color='crust', alpha=0.9),
            dict(type='smoke', x=847, y=110, color='overlay2', rise=12, drift=5, rate=2, alpha=0.1, size=1.4, wobble=6),
            dict(type='smoke', x=1343, y=170, color='overlay2', rise=11, drift=5, rate=2, alpha=0.09, size=1.3, wobble=6),
            dict(type='smoke', x=1925, y=212, color='overlay2', rise=12, drift=5, rate=2, alpha=0.1, size=1.3, wobble=6),
            # the gate lanterns and the porch lamp
            dict(type='glows', items=[dict(x=x, y=y, r=34, color='yellow', speed=1.1 + i * 0.3, flicker=0.35, alpha=0.95) for i, (x, y) in enumerate(lanterns)] +
                                     [dict(x=x, y=y, r=190, color='peach', speed=0.8 + i * 0.2, flicker=0.2, alpha=0.3) for i, (x, y) in enumerate(lanterns)] +
                                     [dict(x=1348, y=652, r=60, color='peach', speed=1.0, flicker=0.3, alpha=0.4)]),
            dict(type='leaves', x0=20, x1=560, y0=250, y1=520, fall=620, count=4, every=[4, 14], speed=30, size=7,
                 colors=['overlay1', 'overlay2', 'lavender'], alpha=0.7),
            dict(type='leaves', x0=2080, x1=2540, y0=250, y1=560, fall=620, count=4, every=[4, 14], speed=30, size=7, drift=-8,
                 colors=['overlay1', 'overlay2', 'lavender'], alpha=0.7),
            # fireflies over the lawns
            dict(type='motes', x0=700, x1=1080, y0=830, y1=900, count=5, colors=['yellow', 'peach'], core=True, coreR=1.6,
                 sizes=[6, 11], ax=[20, 50], ay=[10, 25], alpha=0.5),
            dict(type='motes', x0=1540, x1=1900, y0=830, y1=900, count=5, colors=['yellow', 'peach'], core=True, coreR=1.6,
                 sizes=[6, 11], ax=[20, 50], ay=[10, 25], alpha=0.5)]))


def planes_land():
    """Mocha Planes: the five floating islands, the central one and the cliff in front (traced on the picture)."""
    PLAINS = poly([(0, 450), (30, 415), (80, 345), (100, 395), (115, 300), (240, 300), (330, 330), (350, 300), (400, 272), (450, 300),
                   (460, 390), (490, 360), (510, 390), (560, 410), (700, 440), (790, 465), (815, 490), (790, 530), (740, 570), (700, 600),
                   (640, 640), (560, 680), (500, 720), (440, 780), (380, 820), (330, 800), (260, 760), (200, 720), (120, 680), (50, 640), (0, 610)])
    BLUE = poly([(495, 255), (530, 235), (560, 180), (590, 165), (620, 195), (660, 110), (700, 90), (760, 60), (800, 90), (840, 120),
                 (870, 110), (900, 140), (940, 150), (990, 170), (1030, 180), (1060, 200), (1100, 240), (1140, 260), (1160, 280), (1150, 320),
                 (1120, 360), (1090, 420), (1040, 450), (1030, 625), (960, 630), (950, 570), (910, 590), (880, 575), (840, 548), (800, 522),
                 (760, 492), (720, 462), (680, 432), (640, 412), (600, 382), (560, 352), (520, 302), (495, 268)])
    FOREST = poly([(1375, 345), (1420, 315), (1450, 290), (1480, 240), (1520, 215), (1560, 165), (1600, 110), (1650, 70), (1700, 55),
                   (1750, 50), (1800, 70), (1840, 80), (1890, 140), (1940, 135), (2000, 130), (2060, 150), (2100, 175), (2130, 210),
                   (2150, 250), (2170, 300), (2210, 335), (2230, 345), (2200, 400), (2170, 430), (2140, 460), (2100, 500), (2050, 540),
                   (2000, 560), (1950, 580), (1920, 630), (1880, 640), (1840, 680), (1800, 710), (1770, 740), (1740, 700), (1700, 650),
                   (1670, 620), (1630, 570), (1600, 560), (1560, 540), (1520, 520), (1480, 480), (1450, 460), (1420, 440), (1390, 400)])
    CENTER = poly([(960, 640), (1000, 600), (1060, 595), (1110, 560), (1120, 530), (1140, 527), (1160, 560), (1195, 560), (1205, 500),
                   (1240, 500), (1250, 570), (1285, 560), (1320, 500), (1350, 500), (1360, 570), (1400, 560), (1420, 535), (1440, 535),
                   (1450, 580), (1520, 600), (1600, 630), (1595, 680), (1560, 720), (1500, 760), (1440, 800), (1400, 850), (1350, 880),
                   (1310, 920), (1280, 925), (1240, 880), (1200, 840), (1130, 800), (1080, 750), (1020, 700), (975, 670)])
    SWAMP_P = [(70, 960), (110, 920), (150, 880), (170, 840), (200, 820), (260, 810), (300, 800), (330, 820), (380, 840), (450, 830),
               (480, 800), (510, 780), (560, 790), (600, 760), (640, 750), (680, 720), (720, 730), (770, 740), (840, 800), (880, 830),
               (920, 840), (960, 880), (1010, 920), (1050, 950), (1040, 1000), (1010, 1060), (980, 1100), (940, 1140), (880, 1180),
               (840, 1210), (780, 1240), (700, 1220), (560, 1190), (480, 1180), (400, 1150), (300, 1120), (220, 1080), (150, 1040), (90, 1000)]
    SWAMP = poly(SWAMP_P)
    VOLCANO = poly([(1660, 850), (1720, 810), (1790, 780), (1900, 770), (1960, 740), (2010, 720), (2060, 680), (2100, 660), (2130, 610),
                    (2170, 590), (2200, 560), (2251, 490), (2290, 560), (2340, 580), (2370, 570), (2420, 620), (2460, 640), (2500, 680),
                    (2530, 690), (2560, 720), (2560, 860), (2530, 920), (2490, 990), (2460, 1040), (2400, 1080), (2370, 1100), (2300, 1150),
                    (2250, 1200), (2200, 1250), (2100, 1250), (2060, 1200), (2020, 1160), (1980, 1120), (1930, 1080), (1880, 1040),
                    (1820, 990), (1760, 950), (1720, 920), (1680, 880)])
    CLIFF = poly([(130, H), (170, 1380), (200, 1330), (280, 1300), (350, 1290), (450, 1280), (520, 1240), (620, 1200), (720, 1190),
                  (850, 1205), (1000, 1185), (1180, 1180), (1260, 1160), (1330, 1150), (1400, 1170), (1530, 1190), (1640, 1210), (1700, 1250),
                  (1800, 1270), (1900, 1310), (1980, 1300), (2070, 1330), (2140, 1370), (2200, 1410), (2230, H)])
    return dict(PLAINS=PLAINS, BLUE=BLUE, FOREST=FOREST, CENTER=CENTER, SWAMP=SWAMP, SWAMP_P=SWAMP_P, VOLCANO=VOLCANO, CLIFF=CLIFF)


def planes_sky(a, land, P):
    """The open sky of Mocha Planes: the traced outlines, refined per pixel where trees stand against the sky
    (the forest's crowns, the pines on the blue island), so stars and the dragon show through every gap."""
    coarse = ~nd.binary_dilation(land, iterations=6)
    sm = nd.gaussian_filter(a, (1.0, 1.0, 0))
    # the sky's colour, estimated from the surely-open sky in 160 px wide column blocks, row by row
    bw, nb = 160, W // 160 + 1
    grid = np.full((H, nb, 3), np.nan)
    for y in range(0, H, 4):
        for j in range(nb):
            m = coarse[y, j * bw:(j + 1) * bw]
            if m.sum() > 20: grid[y, j] = np.median(sm[y, j * bw:(j + 1) * bw][m], 0)
    ref = np.zeros((H, W, 3))
    for c in range(3):
        g = grid[:, :, c]
        for j in range(nb):
            v = g[:, j]; ok = ~np.isnan(v)
            g[:, j] = np.interp(np.arange(H), np.nonzero(ok)[0], v[ok]) if ok.sum() > 5 else np.nan
        for y in range(H):
            v = g[y]; ok = ~np.isnan(v)
            g[y] = np.interp(np.arange(nb), np.nonzero(ok)[0], v[ok])
        ref[..., c] = np.asarray(Image.fromarray(nd.gaussian_filter(g, (20, 1)).astype(np.float32)).resize((W, H), Image.BILINEAR))
    skyish = np.sqrt(((sm - ref) ** 2).sum(-1)) < 26
    peak = poly([(600, 250), (640, 140), (700, 90), (760, 50), (800, 85), (850, 125), (890, 150), (900, 250)])   # bluish rock, not sky
    zones = (rect(1380, 20, 2250, 330) | (rect(500, 100, 1160, 250) & ~peak)) & ~(nd.binary_erosion(land, iterations=25) & (YY > 300))
    sky = coarse.copy()
    sky[zones] = skyish[zones]
    sky = nd.binary_opening(sky, iterations=1)
    # stray cloud flecks the colour test left as "land": keep only land pieces that reach into the traced outlines' core
    lab, n = nd.label(~sky)
    core = nd.binary_erosion(land, iterations=12)
    keep = np.zeros(n + 1, bool); keep[np.unique(lab[core])] = True; keep[0] = False
    return ~keep[lab]


def planes_swap_gems(a, L, gems, moves):
    """Move the painted gems between the standing stones: moves = {target stone: colour whose gem goes there}.
    Each gem is found by its colour near its centre, scaled to the target gem's outline and pasted with a soft edge."""
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    def outline(k):
        x, y = gems[k]
        near = (XX - x) ** 2 / 19 ** 2 + (YY - y) ** 2 / 27 ** 2 < 1
        m = near & {'red': (r > g + 40) & (r > b + 30), 'green': (g > r + 25) & (g > b), 'black': L < 55}[k]
        m = nd.binary_fill_holes(nd.binary_closing(m, iterations=2))
        lab, n = nd.label(m)
        m = lab == (1 + np.argmax(nd.sum(m, lab, range(1, n + 1))))
        ys, xs = np.nonzero(m)
        return m, (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    found = {k: outline(k) for k in set(moves) | set(moves.values())}
    out = a.copy()
    for tgt, col in moves.items():
        (tm, (tx0, ty0, tx1, ty1)), (_, (sx0, sy0, sx1, sy1)) = found[tgt], found[col]
        pad = 3   # take a little of the setting around the gem, so its rim comes along
        patch = Image.fromarray(a[sy0 - pad:sy1 + pad, sx0 - pad:sx1 + pad].astype(np.uint8))
        patch = np.asarray(patch.resize((tx1 - tx0 + 2 * pad, ty1 - ty0 + 2 * pad), Image.LANCZOS)).astype(float)
        w = soft(nd.binary_dilation(tm, iterations=2), 1.2)[ty0 - pad:ty1 + pad, tx0 - pad:tx1 + pad, None]
        out[ty0 - pad:ty1 + pad, tx0 - pad:tx1 + pad] = patch * w + out[ty0 - pad:ty1 + pad, tx0 - pad:tx1 + pad] * (1 - w)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def planes():
    # source: ChatGPT (1672x941, the fifth standing stone added in a second pass), upscaled with upscale.py
    src = TODO / 'planes_2560.png'
    a, L = load(src)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    P = planes_land()
    PLAINS, BLUE, FOREST, CENTER, SWAMP, SWAMP_P, VOLCANO, CLIFF = (P[k] for k in ('PLAINS', 'BLUE', 'FOREST', 'CENTER', 'SWAMP', 'SWAMP_P', 'VOLCANO', 'CLIFF'))
    land = PLAINS | BLUE | FOREST | CENTER | SWAMP | VOLCANO | CLIFF
    sky = planes_sky(a, land, P)
    clear = nd.binary_erosion(sky, iterations=30)
    # the waterfall: bright, pale water pouring off the blue island (and the lake it spills from)
    fall = rect(955, 300, 1040, 640) & (L > 120) & (b > r)
    fall = nd.binary_closing(fall, iterations=3)
    # lava: bright, strongly orange cracks on the volcano island
    lava = VOLCANO & (r > 170) & (r > g + 60) & (r > b + 80)
    lava = nd.binary_opening(lava, iterations=1) & ~rect(2180, 470, 2330, 580)   # the summit's sunlit face is not lava
    # the picture has black at the back right, red in front and green on the right; black belongs in front (its stream
    # comes up from the swamp below), so the painted gems are moved: black to the front, red to the right, green to the back
    PAINTED = dict(white=(1141, 573), blue=(1225, 540), black=(1342, 543), red=(1287, 610), green=(1428, 578))
    img = planes_swap_gems(a, L, PAINTED, dict(red='black', green='red', black='green'))
    GEMS = dict(white=(1141, 573), blue=(1225, 540), green=(1342, 543), black=(1287, 610), red=(1428, 578))
    gem = np.zeros((H, W), bool)
    for x, y in GEMS.values(): gem |= (XX - x) ** 2 / 15 ** 2 + (YY - y) ** 2 / 22 ** 2 < 1
    # keep the five colours of the land clear after the Mocha recolor: blend more of the source back in there
    leaf = FOREST & (g > r + 2) & (g > b - 4)
    gold = PLAINS & (r > b + 40) & (g > b + 30)
    blend = np.full((H, W), 0.25)
    blend = np.maximum(blend, soft(leaf, 2) * 0.7)
    blend = np.maximum(blend, soft(VOLCANO, 4) * 0.5)   # red-brown rock, not Mocha pink
    blend = np.maximum(blend, soft(gold, 2) * 0.55)
    blend = np.maximum(blend, soft(nd.binary_dilation(lava, iterations=3), 3) * 0.75)
    blend = np.maximum(blend, soft(gem, 1.5) * 0.9)
    blend = np.maximum(blend, soft(fall | (BLUE & rect(760, 250, 1110, 305) & (b > r + 20)), 2) * 0.45)
    # where the drifting cloud sea lies (open sky low in the picture) and the swamp's pools
    sea = sky & (YY > 640)
    lake = BLUE & rect(740, 248, 1110, 305) & (b > r + 20) & (b > g) & (L > 70)

    def post(bg, scene):
        return {'sky.png': sky_layer(sky, H)}

    # wild magic, tamed: each colour's stream has a temper of its own on its curling path into its stone
    #   white: holy light, blessed - slow and serene, blessings drifting down off it
    #   blue: roaring water, chaos - a rushing, stalling torrent that throws off spray
    #   black: dark magic, ominous - creeping smoke that throbs with a slow heartbeat, swamp lights drifting into it
    #   red: blazing fire, unpredictable - sparks that rush and stall at random, flames licking up, sudden flare-ups
    #   green: giver of life, powerful - a strong heartbeat surging along, spores rising
    G = GEMS
    mana = [
        dict(kind='glitter', colors=['rosewater', 'text', 'yellow', 'white'], count=90, speed=16, size=7, alpha=0.8,
             rhythm=dict(type='pulse', k=2.5, w=0.5), spread=5,
             shed=dict(rate=5, life=[3, 6], speed=[4, 12], g=5, drag=0.6, size=4, along=0.1, colors=['rosewater', 'yellow', 'white']),
             pts=[(300, 466), (420, 478), (540, 462), (650, 450), (790, 420), (870, 380), (945, 392), (955, 440), (905, 452), (888, 410), (950, 372), (1040, 395), (1100, 455),
                  (1128, 515), (G['white'][0], G['white'][1] - 2)]),
        dict(kind='droplet', colors=['blue', 'sapphire', 'sky', 'blue'], count=170, speed=4.5, size=7, alpha=0.9,
             wave=dict(amp=16, waves=5, speed=5, gust=1.2), jitter=2.5, spread=8, tempo=dict(amp=0.6, k=2.5, w=3, gust=0.45),
             shed=dict(rate=45, life=[0.5, 1.2], speed=[40, 110], g=170, drag=0.8, size=3.5, along=0.5, colors=['sky', 'white', 'sapphire', 'blue']),
             pts=[(1045, 288), (1095, 300), (1140, 338), (1125, 380), (1160, 405), (1205, 392), (1238, 425), (1232, 480), (G['blue'][0], G['blue'][1] - 2)]),
        dict(kind='smoke', colors=['mauve', 'lavender', 'mauve', 'pink'], dark='crust', count=100, speed=26, size=11, alpha=0.8, surge=0.3,
             rhythm=dict(type='heart', period=4.5, k=1.2, base=0.6, swell=0.4), spread=7, helix=dict(amp=8, turns=5, speed=0.6),
             feeders=dict(pts=[(250, 880), (350, 930), (480, 950), (600, 940), (700, 900), (560, 880), (420, 890), (780, 880)],
                          every=[4, 9], max=3, size=22, colors=['teal', 'green', 'mauve']),
             shed=dict(rate=4, life=[3, 6], speed=[5, 14], g=6, drag=0.5, size=9, along=0, colors=['mauve']),
             pts=[(870, 845), (905, 760), (935, 690), (985, 650), (1060, 640), (1150, 662), (1220, 652), (1262, 628),
                  (G['black'][0], G['black'][1] - 2)]),
        dict(kind='ember', colors=['red', 'peach', 'yellow', 'red'], count=200, speed=4.5, size=9, alpha=1,
             rhythm=dict(type='packets', k=5), jitter=6, spread=6, tempo=dict(amp=0.5, k=3, w=2, gust=0.5, wild=1.5),
             shed=dict(rate=60, life=[0.5, 1.3], speed=[25, 70], g=-100, drag=1.2, size=7, along=0.3, colors=['yellow', 'peach', 'red']),
             flares=dict(every=[2.5, 7], count=40, size=60),
             pts=[(2208, 585), (2120, 592), (2030, 632), (1940, 682), (1850, 722), (1760, 745), (1690, 740), (1650, 725), (1612, 668), (1565, 690), (1590, 735), (1530, 700), (1480, 650), (1450, 606),
                  (G['red'][0], G['red'][1] - 2)]),
        dict(kind='leaf', colors=['green', 'teal', 'green', 'yellow'], count=130, speed=8, size=8, alpha=0.9,
             helix=dict(amp=15, turns=5, speed=2), spread=2, rhythm=dict(type='heart', period=2.2, k=1.5, base=0.45, swell=0.7),
             tempo=dict(amp=0.25, k=1, w=2),
             shed=dict(rate=10, life=[2, 4], speed=[10, 30], g=-12, drag=0.7, size=4, along=0.2, colors=['green', 'teal', 'yellow']),
             pts=[(1732, 318), (1695, 350), (1650, 400), (1585, 440), (1562, 500), (1600, 528), (1622, 490), (1580, 462), (1520, 488), (1460, 500), (1400, 506), (1362, 522), (G['green'][0], G['green'][1] - 2)])]
    for i, m in enumerate(mana): m.update(ph=i * 1.25)
    gemc = dict(white='rosewater', blue='blue', black='mauve', red='red', green='green')
    # the summoning circle: a pentagram on the ground between the stones' feet; the stones are cut out and drawn over it
    BASES = dict(white=(1133, 628), blue=(1220, 590), green=(1344, 593), red=(1428, 635), black=(1287, 658))
    STONES = [poly([(1112, 547), (1125, 535), (1140, 526), (1152, 535), (1158, 548), (1162, 631), (1104, 628), (1106, 580)]),
              poly([(1197, 517), (1210, 505), (1224, 498), (1238, 508), (1242, 518), (1246, 592), (1194, 592)]),
              poly([(1325, 520), (1334, 508), (1342, 501), (1358, 510), (1366, 521), (1368, 595), (1320, 595)]),
              poly([(1265, 575), (1276, 566), (1287, 559), (1302, 568), (1312, 580), (1316, 660), (1259, 660)]),
              poly([(1412, 545), (1421, 537), (1430, 531), (1446, 540), (1456, 555), (1456, 637), (1399, 637)])]
    stones = np.zeros((H, W), bool)
    for m in STONES: stones |= m

    return dict(
        title='Mocha Planes', src=img, recolor=V_VIVID, blend=blend, post=post, fg=(soft(stones, 0.8), 490, 670),
        mask=dict(r=soft(fall, 1.5), g=soft(sea, 8) * 0.35, b=soft(lava, 1.5) * 0.8,
                  a=soft(sea, 20) * band(1000, 1440, 150) * 0.35),
        scene=dict(skyMask=dict(src='sky.png', y=0), amp=dict(water=1.2, sky=1, lights=1.6, fog=0.6), fall=1.2, lightCell=8,
                   skyFlow=dict(speed=0.5, scale=1.4, shade=0.25), fog=dict(color='lavender', speed=0.4), effects=[
            # the sky: stars, a shooting star now and then
            dict(type='stars', layer='sky', points=[[x, y, 2] for x, y in sample(clear & (YY < 560), 140, 7)], color='lavender', scale=0.6,
                 alpha=0.8, spMin=0.3),
            dict(type='shootingStar', layer='sky', x0=1100, x1=2400, y0=30, y1=250, every=[30, 80], color='lavender'),
            # plains: golden light shafts, pollen drifting on the wind, doves circling the temple, the dome catching the light
            dict(type='rays', items=[dict(x0=170, w0=70, x1=230, w1=170, y0=0, y1=480, color='yellow', alpha=0.12, speed=0.2, sway=18),
                                     dict(x0=420, w0=60, x1=470, w1=150, y0=0, y1=470, color='rosewater', alpha=0.1, speed=0.25, sway=18),
                                     dict(x0=650, w0=40, x1=700, w1=110, y0=60, y1=480, color='yellow', alpha=0.08, speed=0.3, sway=14)]),
            dict(type='motes', x0=20, x1=800, y0=330, y1=500, count=34, colors=['yellow', 'peach', 'rosewater'], sizes=[3, 7], ax=[40, 110],
                 ay=[10, 30], alpha=0.6, core=True, coreR=1.2),
            dict(type='leaves', x0=60, x1=700, y0=380, y1=470, fall=120, count=6, every=[2, 7], speed=10, sway=30, drift=40, size=4,
                 colors=['yellow', 'rosewater', 'peach'], alpha=0.7),
            dict(type='glows', items=[dict(x=395, y=335, r=70, color='yellow', speed=0.4, alpha=0.18),
                                      dict(x=180, y=330, r=120, color='rosewater', speed=0.3, alpha=0.08)]),
            dict(type='flare', every=[18, 35], rise=0.6, hold=0.4, fall=1.2, core='white', items=[dict(x=397, y=262, r=40, color='yellow', alpha=0.7)]),
            dict(type='doves', x=330, y=255, rx=[90, 240], ry=[20, 55], count=6, color='rosewater', glow='yellow', alpha=0.9, size=1.1),
            # the blue island: the lake glitters, spray drifts off the falls, wisps over the water
            dict(type='glints', points=sample(lake, 300, 9), colors=['sky', 'sapphire', 'white'], count=30, size=14, alpha=0.7),
            dict(type='haze', x0=900, x1=1090, y0=590, y1=650, count=5, w=110, h=40, color='lavender', alpha=0.22, speed=4),
            dict(type='motes', x0=760, x1=1100, y0=225, y1=290, count=12, colors=['sky', 'blue', 'sapphire'], sizes=[6, 11], ax=[30, 80], ay=[4, 10],
                 alpha=0.5, core=True, coreR=1.4),
            # the waterfall's spray where it falls into the void
            dict(type='waterfall', falls=[], mist=dict(x0=955, x1=1040, y=625, count=8, color='lavender')),
            # swamp: mist drifting over the pools, will-o'-wisps among the dead trees
            dict(type='haze', x0=100, x1=950, y0=860, y1=980, count=7, w=280, h=55, color='lavender', alpha=0.24, speed=5, clip=SWAMP_P),
            dict(type='motes', x0=180, x1=950, y0=820, y1=960, count=9, colors=['teal', 'green', 'mauve'], core=True, coreR=2.5, sizes=[12, 20],
                 ax=[30, 70], ay=[10, 25], alpha=0.8),
            # forest: fireflies and green mist drifting between the trunks
            dict(type='haze', x0=1420, x1=2150, y0=240, y1=340, count=8, w=230, h=45, color='green', alpha=0.2, speed=4,
                 clip=[(1390, 345), (1480, 250), (1650, 190), (1900, 180), (2120, 230), (2225, 345), (2150, 390), (1450, 390)]),
            dict(type='haze', x0=1500, x1=2100, y0=170, y1=280, count=5, w=180, h=40, color='teal', alpha=0.12, speed=3,
                 clip=[(1390, 345), (1480, 250), (1650, 190), (1900, 180), (2120, 230), (2225, 345), (2150, 390), (1450, 390)]),
            dict(type='motes', x0=1450, x1=2180, y0=180, y1=470, count=22, colors=['yellow', 'green', 'yellow'], core=True, coreR=1.6,
                 sizes=[6, 11], ax=[20, 60], ay=[10, 30], alpha=0.55),
            # volcano: a thick smoke plume, eruptions now and then, sparks off the cracks, lava dripping off the island
            dict(type='smoke', x=2251, y=495, color='surface2', rise=22, drift=-9, rate=4, alpha=0.4, size=3.6, wobble=9, spread=10, life=[6, 10]),
            dict(type='smoke', x=2251, y=495, color='overlay1', rise=16, drift=-6, rate=2, alpha=0.25, size=2.2, wobble=6, spread=6),
            dict(type='eruption', x=2251, y=498, every=[9, 20], count=80, speed=[160, 360], spread=0.7, gravity=150, size=8, fountain=4,
                 colors=['yellow', 'peach', 'red', 'peach'], ash='surface1'),
            dict(type='embers', x=2251, y=505, spread=22, rate=14, rise=110, size=9),
            dict(type='embers', x=2150, y=760, spread=160, rate=3, rise=60, size=5, life=[1.5, 3]),
            dict(type='drips', points=[(1846, 936), (2090, 1002), (2137, 954), (2196, 1023)], every=[1.5, 5], fall=420, gravity=110, size=5,
                 colors=['peach', 'yellow', 'red']),
            dict(type='glows', items=[dict(x=x, y=y, r=60, color='peach', speed=rnd_speed(i), alpha=0.12)
                                      for i, (x, y) in enumerate(sample(nd.binary_erosion(lava, iterations=1), 30, 4))]),
            # the summoning circle on the ground (under the cut-out stones), the five kinds of magic, the gems
            dict(type='sigil', pts=[BASES[k] for k in ('white', 'blue', 'green', 'red', 'black')],
                 colors=['rosewater', 'blue', 'green', 'red', 'mauve'], cx=1282, cy=623, rx=172, ry=42, every=[45, 75], column=False, alpha=0.8),
            dict(type='mana', items=mana),
            dict(type='glows', items=[dict(x=x, y=y, r=48 if k != 'black' else 75, color=gemc[k], speed=0.5 + i * 0.07, ph=i * 1.25, alpha=0.9 if k != 'black' else 0.3, surge=1.2)
                                      for i, (k, (x, y)) in enumerate(GEMS.items())])]))


LAUNDRY_DRUMS = [(156, 913, 94, 171), (432, 888, 72, 127), (623, 880, 45, 103)]   # portholes with laundry: cx, cy, rx, ry


def laundromat():
    # source: made with ChatGPT, then upscaled with `upscale.py laundromat.png laundromat_2560.png`
    a, L = load(TODO / 'laundromat_2560.png')
    # the mug came out with two handles: the left one is painted over by mirroring the background beside it
    fix = a.copy()
    for y in range(1050, 1140):
        for x in range(1098, int(1126 + (y - 1045) * 0.08) + (2 if y > 1085 else 0)):   # up to the mug's outline
            fix[y, x] = a[y, 1097 - (x - 1098)]
    src = Image.fromarray(fix.astype(np.uint8))
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # the shop window's glass: above the sill, minus the hanging plant's bulbs, the potted plant and the table things
    sill = YY < 1000 + (XX - 1930) * 0.21
    win = poly([(1850, 70), (1925, 0), (2455, 0), (2455, 1075), (1850, 1075)]) & sill
    bulbs = nd.binary_dilation((L > 185) & (r > b + 40) & rect(1830, 0, 2460, 560), iterations=6)
    plant = rect(2330, 720, 2560, 1100) & ~((b > g + 25) & (YY < 1000) & (L < 120))   # everything but the blue-violet street
    plant = nd.binary_opening(plant, iterations=2)
    lab, n = nd.label(plant)
    plant = nd.binary_dilation(nd.binary_fill_holes(lab == 1 + int(np.argmax(nd.sum(plant, lab, range(1, n + 1))))), iterations=3)
    table = poly([(1700, 900), (1965, 900), (1965, 1100), (1700, 1100)]) | rect(1860, 1015, 2090, 1170)
    glass = win & ~bulbs & ~plant & ~table
    GX, GY, GX1, GY1 = 1840, 0, 2460, 1080              # glass mask stored cropped to this box
    # the wet street: rings where drops land in the puddles
    street = glass & (YY > 805 + (XX - 1850) * 0.03)
    SQUASH = 0.25
    room = nd.distance_transform_edt(street, sampling=(1 / SQUASH, 1)) - 3
    drops = [[x, y, round(float(min(room[y, x], 24)), 1)] for x, y in sample(street & (room >= 6), 220, 13)]
    lampref = street & (((XX - 1930) ** 2 < 900) | ((XX - 2210) ** 2 < 700))    # the lamp light's streaks on the road
    # fairy-light bulbs and the machines' indicator lights
    lab, _ = nd.label((L > 185) & (r > b + 40) & rect(1830, 0, 2460, 560))
    fairy = [[(s[1].start + s[1].stop) // 2, (s[0].start + s[0].stop) // 2] for s in nd.find_objects(lab)
             if 40 <= (s[0].stop - s[0].start) * (s[1].stop - s[1].start) <= 1600]
    leds = [(183, 592, 'green'), (218, 594, 'red'), (447, 606, 'green'), (471, 607, 'red'), (632, 617, 'green'),
            (648, 618, 'red'), (760, 627, 'green'), (775, 628, 'red'), (857, 633, 'yellow'), (866, 634, 'red'), (937, 638, 'yellow')]
    # the neon sign (pink frame, teal ring): it breathes in the B channel and stutters as a whole
    neon = rect(2200, 170, 2410, 480) & (((r > 200) & (b > 140) & (g < 170)) | ((g > 180) & (b > 160) & (r < 170)))
    neon = nd.binary_dilation(neon, iterations=2)
    # the sleeping cat: orange fur in its box
    cat = rect(1300, 850, 1705, 995) & (r > b + 45)
    cat = nd.binary_closing(nd.binary_opening(cat, iterations=2), iterations=6)
    lab, n = nd.label(cat)
    cat = nd.binary_fill_holes(lab == 1 + int(np.argmax(nd.sum(cat, lab, range(1, n + 1)))))
    CX, CY, CX1, CY1 = 1295, 845, 1710, 1000
    # hanging plants sway a little more towards their tips
    leaves = ((g > b + 4) & (g > r - 25) & rect(80, 0, 480, 540)) | ((g > b - 3) & (L < 150) & rect(1625, 230, 1850, 500))
    leaves = nd.binary_opening(leaves, iterations=1)
    plants = soft(nd.binary_closing(nd.binary_dilation(leaves, iterations=5), iterations=6), 4)
    plants *= np.where(XX < 600, np.clip(YY / 450, 0.15, 1), np.clip((YY - 230) / 250, 0.15, 1))
    # green leaves keep a little of their colour (the palette mapping turns them grey)
    green = (g > b + 4) & (g > r - 25) & ~win

    def post(bg, scene):
        out = {}
        gm = Image.fromarray((soft(glass, 0.8)[GY:GY1, GX:GX1] * 255).astype(np.uint8))
        out['glass.png'] = Image.merge('RGBA', [gm.point(lambda v: 255)] * 3 + [gm])
        catm = soft(cat, 1.2)[CY:CY1, CX:CX1]
        out['cat.png'] = Image.fromarray(np.dstack([bg[CY:CY1, CX:CX1], catm * 255]).astype(np.uint8))
        for i, (cx, cy, rx, ry) in enumerate(LAUNDRY_DRUMS):
            x0, y0, x1, y1 = cx - rx, cy - ry, cx + rx + 1, cy + ry + 1
            rr = np.sqrt(((XX[y0:y1, x0:x1] - cx) / rx) ** 2 + ((YY[y0:y1, x0:x1] - cy) / ry) ** 2)
            al = np.clip((0.97 - rr) / 0.12, 0, 1)        # turns fully inside, blends into the still rim
            out[f'drum{i}.png'] = Image.fromarray(np.dstack([bg[y0:y1, x0:x1], al * 255]).astype(np.uint8))
            scene['effects'].insert(0, dict(type='spin', src=f'drum{i}.png', x=x0, y=y0, cx=cx, cy=cy, rx=rx, ry=ry,
                                            speed=1.1 + 0.2 * i, run=8 + i, rest=3, ph=i * 5.3, spinEvery=[90, 200], spinSpeed=8))
        return out

    return dict(
        title='Mocha Laundromat', src=src, recolor=V_VIVID, post=post,
        blend=np.maximum.reduce([0.3 * soft(nd.binary_dilation(green, iterations=2), 3), 0.25 * soft(cat, 3),
                                 0.45 * soft(sum((((XX - cx) / rx) ** 2 + ((YY - cy) / ry) ** 2 < 1.0) for cx, cy, rx, ry in LAUNDRY_DRUMS) > 0, 4)]),
        mask=dict(g=plants * 0.25, b=soft(neon, 1.5) * 0.9, a=soft(glass, 3) * band(620, 800, 80) * 0.5),
        scene=dict(amp=dict(fog=0.5, lights=1.2), lightCell=40, fog=dict(color='lavender', speed=0.6), effects=[
            # drops in the puddles, the street lamp glittering in them
            dict(type='ripples', points=drops, every=[0.2, 0.8], size=24, squash=SQUASH, color='lavender', shade='crust', alpha=0.4),
            dict(type='glints', points=sample(lampref, 200, 5), colors=['peach', 'yellow', 'rosewater'], count=10, size=12, alpha=0.5),
            dict(type='sweep', mask='glass.png', x=GX, y=GY, every=[30, 75], dur=[6, 9], y0=835, y1=850, refl=150,
                 color='yellow', r=26, alpha=1),
            dict(type='rain', mask='glass.png', x=GX, y=GY, count=220, len=44, speed=950, slant=0.08, color='lavender', alpha=0.25, drops=90),
            dict(type='breathe', src='cat.png', x=CX, y=CY, amount=0.012, speed=1.5),
            dict(type='clock', x=1408, y=327, r=105, color='crust', second='red'),
            # neon sign and ceiling tube, each stuttering as a whole now and then
            dict(type='glows', stutter=[25, 70], items=[dict(x=x, y=y, r=70, color='pink', speed=0.5, alpha=0.3)
                                                        for x, y in [(2215, 260), (2215, 420), (2300, 470), (2390, 420), (2390, 260), (2300, 205)]]
                 + [dict(x=2300, y=370, r=110, color='teal', speed=0.6, alpha=0.3)]),
            dict(type='glows', stutter=[60, 160], items=[dict(x=x, y=82, r=90, color='peach', speed=0.3, alpha=0.18) for x in range(1020, 1500, 80)]),
            # fairy lights, desk lamp, vending machine
            dict(type='glows', items=[dict(x=x, y=y, r=34, color=['peach', 'yellow'][i % 2], speed=rnd_speed(i), flicker=0.1, alpha=0.5)
                                      for i, (x, y) in enumerate(fairy)]),
            dict(type='glows', items=[dict(x=1160, y=660, r=60, color='yellow', speed=0.5, flicker=0.05, alpha=0.5),
                                      dict(x=1160, y=700, r=260, color='peach', speed=0.3, alpha=0.14),
                                      dict(x=1550, y=640, r=200, color='peach', speed=0.4, alpha=0.1)]),
            dict(type='glows', items=[dict(x=x, y=y, r=16, color=c, blink=(i % 3 == 0), speed=rnd_speed(i), alpha=0.8)
                                      for i, (x, y, c) in enumerate(leds)]),
            # steam from the mug and lint drifting in the lamp light
            dict(type='smoke', x=1180, y=1040, color='text', rise=12, drift=2, rate=2.5, alpha=0.1, size=0.8, wobble=5, life=[3, 5]),
            dict(type='motes', x0=1000, x1=1400, y0=600, y1=950, count=14, colors=['peach', 'yellow', 'rosewater'],
                 sizes=[3, 6], ax=[10, 30], ay=[10, 30], alpha=0.45)]))


def white_alpha(a):   # a 0..1 mask as white with that alpha (canvas compositing goes by alpha)
    m = (np.clip(a, 0, 1) * 255).astype(np.uint8)
    return Image.fromarray(np.dstack([np.full_like(m, 255)] * 3 + [m]), 'RGBA')


NEU_PARTS = {   # name -> region of the picture it lies in (x0, y0, x1, y1), and the way it drifts when the view "breathes"
    'dach': ((800, 0, 1610, 455), (0, -1)),
    'torbau': ((180, 740, 722, 1200), (-1, 0.15)),
    'palas': ((740, 300, 1790, 992), None),          # with the north tower; stays put like the rock
    'fels': ((540, 993, 2160, 1430), None),
    'ritterhaus': ((1790, 680, 2112, 1030), (0.55, 0)),
    'viereckturm': ((2112, 480, 2268, 900), (0.8, -0.25)),
    'kemenate': ([(2238, 740, 2510, 900), (2100, 900, 2510, 1010)], (1, 0)),   # with the slab it stands on
}


def neuschwanstein():
    # source: ChatGPT exploded view (1672x941), upscaled with upscale.py; every label, line and number is drawn by hud.js
    src = TODO / 'neuschwanstein.png'
    dest = ROOT / 'wallpapers' / 'animated' / 'mocha-neuschwanstein'

    def post(bg, scene):
        L = bg.mean(2)
        # the plain backdrop: smooth, dark pixels connected to the picture's edge
        g = sum(nd.gaussian_gradient_magnitude(bg[..., c], 1.5) for c in range(3))
        lab, _ = nd.label((g < 7) & (L < 70))
        edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
        void = nd.binary_opening(np.isin(lab, edge[edge > 0]), iterations=2)
        fg = nd.binary_fill_holes(nd.binary_closing(~void, iterations=3))
        lab, n = nd.label(fg)
        sizes = nd.sum(fg, lab, range(1, n + 1))
        fg = np.isin(lab, 1 + np.nonzero(sizes > 400)[0])
        # a clean plate: the backdrop continued under every part that moves (normalized blur of the backdrop)
        keep = void & ~nd.binary_dilation(fg, iterations=4)
        k = keep.astype(float)
        fill = np.zeros_like(bg)
        for s in (300, 100, 30):   # coarse to fine: deep inside a large part only the wide blur has any backdrop to go by
            w = nd.gaussian_filter(k, s)
            f = np.stack([nd.gaussian_filter(bg[..., c] * k, s) for c in range(3)], 2) / (w[..., None] + 1e-9)
            t = np.clip(w / 0.05, 0, 1)[..., None] if s < 300 else 1
            fill = fill * (1 - t) + f * t
        plate = bg.copy()
        parts, files, alpha_all = [], {}, np.zeros((H, W))
        for name, (region, drift) in NEU_PARTS.items():
            box = np.zeros((H, W), bool)
            for r in (region if isinstance(region, list) else [region]): box |= rect(*r)
            m = fg & box
            if drift:   # a moving part takes everything that is not backdrop with it (dark spire tips, its shadow slab)
                lab, n = nd.label(~void & box)
                sizes = nd.sum(lab > 0, lab, range(1, n + 1))
                m = nd.binary_fill_holes(np.isin(lab, 1 + np.nonzero(sizes > 30)[0]))
            ys, xs = np.nonzero(m)
            bx0, by0, bx1, by1 = xs.min() - 4, ys.min() - 4, xs.max() + 5, ys.max() + 5
            a = np.clip(nd.gaussian_filter(nd.binary_dilation(m, iterations=1).astype(float), 0.8) * 1.4, 0, 1)
            e = (m & ~nd.binary_erosion(m, iterations=2)).astype(float)
            e = np.clip(nd.gaussian_filter(e, 0.7) * 1.8, 0, 1)
            crop = (slice(by0, by1), slice(bx0, bx1))
            files[f'parts/{name}_edge.png'] = white_alpha(e[crop])
            p = dict(name=name, x=int(bx0), y=int(by0), w=int(bx1 - bx0), h=int(by1 - by0))
            if drift:   # a moving part: cut it out and remove it from the plate
                rgba = np.dstack([bg[crop], a[crop] * 255]).clip(0, 255).astype(np.uint8)
                files[f'parts/{name}.png'] = Image.fromarray(rgba, 'RGBA')
                p['drift'] = drift
                grow = nd.binary_dilation(m, iterations=6)
                plate[grow] = fill[grow]
            alpha_all = np.maximum(alpha_all, m)
            parts.append(p)
        dest.mkdir(parents=True, exist_ok=True)
        Image.fromarray(plate.clip(0, 255).astype(np.uint8)).save(dest / 'background.jpg', quality=93)
        (dest / 'parts').mkdir(exist_ok=True)
        scene['parts'] = parts
        files['void.png'] = white_alpha(soft(void & ~nd.binary_dilation(fg, iterations=3), 2))
        debug(OUT / 'dbg_neuschwanstein_parts.jpg', Image.fromarray(bg.astype(np.uint8)), None, alpha_all, None, void)
        return files

    return dict(
        title='Mocha Neuschwanstein', src=src, recolor=V_SOFT, blend=0.3, post=post, scripts=['neuschwanstein/hud.js'],
        scene=dict(effects=[
            dict(type='motes', x0=0, x1=2560, y0=0, y1=1440, count=40, colors=['lavender', 'teal', 'overlay2'],
                 sizes=[2, 4], ax=[20, 60], ay=[20, 60], alpha=0.35)]))


def rnd_speed(i):   # a fixed spread of speeds so neighbouring lights never pulse in step
    return round(0.6 + (i * 0.37) % 0.8, 2)


SCENES = dict(neuschwanstein=neuschwanstein, fjord=fjord, laundromat=laundromat, planes=planes, manor=manor, sanctum=sanctum, market=market, bookshop=bookshop, canal=canal, forge=forge, tearoom=tearoom, airship=airship, city=city, mountains=mountains, tranquility=tranquility, beach=beach, street=street, dusk=dusk, citadel=citadel,
              attic=attic, temple=temple, greenhouse=greenhouse, mushrooms=mushrooms, **{'citadel-night': lambda: citadel(night=True)})

INDEX = """<!doctype html>
<html><head><meta charset="utf-8"><title>{title}</title>
<style>html,body{{margin:0;height:100%;background:#11111b;overflow:hidden}}canvas{{position:fixed;inset:0;width:100vw;height:100vh;display:block}}</style>
</head><body><canvas id="gl"></canvas><canvas id="fx"></canvas>
<script src="scene.js"></script><script src="engine.js"></script>{scripts}</body></html>
"""


def build(name):
    d = SCENES[name]()
    dest = ROOT / 'wallpapers' / 'animated' / f'mocha-{name}'
    dest.mkdir(parents=True, exist_ok=True)
    src = d['src'] if isinstance(d['src'], Image.Image) else str(d['src'])   # a scene may hand over a retouched image
    bg = mocha.recolor(src, None if d.get('blend') is not None else str(dest / 'background.jpg'), **d['recolor'])
    blend = d.get('blend')
    if blend is not None and np.any(blend):   # mix some of the source back in (keeps hues the palette mapping would flatten)
        orig = Image.open(src).convert('RGB') if isinstance(src, str) else src.convert('RGB')
        if np.ndim(blend):   # a per-pixel amount (an array the size of the picture)
            k = np.clip(blend, 0, 1)[..., None]
            bg = Image.fromarray((np.asarray(bg).astype(float) * (1 - k) + np.asarray(orig).astype(float) * k).clip(0, 255).astype(np.uint8))
        else:
            bg = Image.blend(bg, orig, blend)
        bg.save(dest / 'background.jpg', quality=93)
    # everything cut from the picture from here on (foreground, layers, patches) uses the pixels exactly as the
    # browser will show them, so the cutouts never differ from the background by the JPEG's compression
    bg = Image.open(dest / 'background.jpg').convert('RGB')
    if 'post' in d:   # scene tweaks that need the recolored pixels; may return extra image files
        for fname, im in (d['post'](np.asarray(bg).astype(float), d['scene']) or {}).items():
            im.save(dest / fname, optimize=True)
    bg.resize((640, 360)).save(dest / 'preview.jpg', quality=85)
    m = d.get('mask', {})
    save_mask(dest / 'mask.png', m.get('r'), m.get('g'), m.get('b'), m.get('a'))
    scene = dict(width=W, height=H, background='background.jpg', mask='mask.png', **d['scene'])
    if 'fg' in d:
        fgm, y0, y1 = d['fg']
        cutout(dest / 'foreground.png', bg, fgm, y0, y1)
        scene['foreground'] = dict(src='foreground.png', y=y0)
    # extra image layers cut from the recolored picture, optionally lightened: name -> (mask, y0, y1, lighten)
    for fname, (lm, y0, y1, lighten) in d.get('layers', {}).items():
        arr = np.asarray(bg).astype(float)
        arr = arr + (255 - arr) * lighten
        cutout(dest / fname, Image.fromarray(arr.clip(0, 255).astype(np.uint8)), lm, y0, y1)
    (dest / 'scene.js').write_text('window.SCENE = ' + json.dumps(scene, separators=(',', ':')) + ';\n', encoding='utf-8')
    shutil.copy(ENGINE, dest / 'engine.js')
    for f in d.get('scripts', []):   # scene-specific scripts (overlays drawn on top of the engine)
        shutil.copy(Path(__file__).parent / f, dest / Path(f).name)
    tags = ''.join(f'<script src="{Path(f).name}"></script>' for f in d.get('scripts', []))
    (dest / 'index.html').write_text(INDEX.format(title=d['title'], scripts=tags), encoding='utf-8')
    (dest / 'project.json').write_text(json.dumps(dict(file='index.html', preview='preview.jpg', title=d['title'], type='web'), indent=2), encoding='utf-8')
    pts = [(e['points'], (255, 255, 0)) for e in d['scene']['effects'] if e['type'] in ('stars',)]
    debug(OUT / f'dbg_{name}.jpg', bg, m.get('r'), m.get('g'), m.get('b'), m.get('a'), pts, d['fg'][0] if 'fg' in d else None)
    print(f'built {dest.name}')


if __name__ == '__main__':
    for n in (sys.argv[1:] or SCENES): build(n)
