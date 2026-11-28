r"""Upscales a too-small source image to 2560x1440 with RealESRGAN x4 (then Lanczos down to the exact size).

usage:  C:\comfyui\engine\ComfyUI\.venv\Scripts\python.exe -I upscale.py in.png out.png
Needs torch + spandrel (the ComfyUI venv has both) and the model from C:\comfyui\models\upscale_models.
The source should already be about 16:9; it is scaled, not cropped.
"""
import sys
import numpy as np
import torch
from PIL import Image
from safetensors.torch import load_file
from spandrel import ModelLoader

MODEL = 'C:/comfyui/models/upscale_models/RealESRGAN_x4plus.safetensors'

src, dst = sys.argv[1], sys.argv[2]
dev = 'cuda' if torch.cuda.is_available() else 'cpu'
model = ModelLoader().load_from_state_dict(load_file(MODEL)).model.eval().to(dev)
x = torch.from_numpy(np.asarray(Image.open(src).convert('RGB')).astype(np.float32) / 255).permute(2, 0, 1)[None].to(dev)
with torch.no_grad():
    y = model(x).clamp(0, 1)[0].permute(1, 2, 0).cpu().numpy()
Image.fromarray((y * 255 + 0.5).astype(np.uint8)).resize((2560, 1440), Image.LANCZOS).save(dst)
