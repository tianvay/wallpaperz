"""Turns worldmask.b64 (0.5 deg land bits) into the grey land.png that Mocha Planetarium OLED uses for its earth."""
import base64, pathlib
import numpy as np
from PIL import Image
here = pathlib.Path(__file__).parent
bits = np.unpackbits(np.frombuffer(base64.b64decode((here / 'worldmask.b64').read_text()), np.uint8))
im = Image.fromarray((bits[:720 * 360].reshape(360, 720) * 255).astype('uint8'))
im = im.resize((1440, 720), Image.BICUBIC)
out = here.parent.parent / 'wallpapers' / '3d' / 'mocha-planetarium-oled' / 'land.png'
im.save(out, optimize=True)
print(len(bits), 'bits ->', out)
