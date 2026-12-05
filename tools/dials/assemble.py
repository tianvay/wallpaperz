"""Writes the dial wallpapers: tools/dials/<name>.html -> wallpapers/animated/mocha-<name>/index.html.
The world land mask (worldmask.b64, Natural Earth 1:110m, 0.5 deg bits) replaces the __WM__ placeholder."""
import pathlib, sys
here = pathlib.Path(__file__).parent
wm = (here / 'worldmask.b64').read_text().strip()
names = sys.argv[1:] or [p.stem for p in here.glob('*.html')]
for n in names:
    src = (here / f'{n}.html').read_text(encoding='utf-8').replace('__WM__', wm)
    out = here.parent.parent / 'wallpapers' / 'animated' / f'mocha-{n}' / 'index.html'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(src, encoding='utf-8', newline='\n')
    print('wrote', out)
