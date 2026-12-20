"""Textures for the city sights from the local image generator (FLUX.3 klein).

    python tools/osm/gentex.py <out_dir> <name> "<prompt>" [seed ...]
    python tools/osm/gentex.py <out_dir> --json prompts.json [seed ...]    # {"name": "prompt", ...}
    python tools/osm/gentex.py --pick <out_dir>/<name>_<seed>.png <city>/tex/<name>.jpg [--flat]

Generation writes <out_dir>/<name>_<seed>.png (seeds 11 12 by default); look at the seeds, then --pick one: it saves
a jpg (quality 88). --flat removes uneven lighting (divides by a wide blur, multiplies by the mean), useful for glass
and large panels. Run only ONE generation at a time: the server queues badly and concurrent calls time out.

Prompt pattern that works: "orthographic flat front view of <material, colour, pattern, joint sizes>, evenly lit,
no perspective, seamless texture, architectural texture map" (for roofs: "orthographic top-down view of ...").
"""
import json, os, sys, urllib.request

API = 'http://127.0.0.1:7860'


def gen(out, name, prompt, seeds):
    os.makedirs(out, exist_ok=True)
    for sd in seeds:
        body = json.dumps({'mode': 'image', 'model': 'flux3', 'style': 'none', 'seed': sd, 'prompt': prompt,
                           'width': 1024, 'height': 1024}).encode()
        req = urllib.request.Request(API + '/api/generate', data=body, headers={'Content-Type': 'application/json'})
        r = json.load(urllib.request.urlopen(req, timeout=600))
        img = urllib.request.urlopen(API + '/bild/' + r['image']).read()
        fn = os.path.join(out, f'{name}_{sd}.png')
        open(fn, 'wb').write(img)
        print(fn, r.get('seconds'), flush=True)


def pick(src, dst, flat=False):
    from PIL import Image, ImageChops, ImageFilter, ImageStat
    im = Image.open(src).convert('RGB')
    if flat:
        blur = im.filter(ImageFilter.GaussianBlur(120))
        mean = ImageStat.Stat(im).mean
        px, bl = im.load(), blur.load()
        for y in range(im.height):
            for x in range(im.width):
                px[x, y] = tuple(min(255, int(px[x, y][c] / max(bl[x, y][c], 1) * mean[c])) for c in range(3))
    os.makedirs(os.path.dirname(dst) or '.', exist_ok=True)
    im.save(dst, quality=88)
    print('saved', dst)


if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == '--pick':
        pick(a[1], a[2], '--flat' in a)
    elif len(a) >= 2 and a[1] == '--json':
        seeds = [int(s) for s in a[3:]] or [11, 12]
        for n, p in json.load(open(a[2], encoding='utf-8')).items():
            gen(a[0], n, p, seeds)
    elif len(a) >= 3:
        gen(a[0], a[1], a[2], [int(s) for s in a[3:]] or [11, 12])
    else:
        print(__doc__)
