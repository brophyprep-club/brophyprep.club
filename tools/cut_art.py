"""Turns ChatGPT's watercolour sheets (art/raw/sheet*.png, 4x3 paintings on white) into see-through sprites
for the home page background: img/art/a01.webp ... plus art.js with their sizes. Run: python tools/cut_art.py"""
import glob, json, os
import numpy as np
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, "..")
out = os.path.join(root, "img", "art"); os.makedirs(out, exist_ok=True)
for f in glob.glob(os.path.join(out, "a*.webp")): os.remove(f)

def lift(im):
    """White paper becomes transparent; the paint keeps its soft edges."""
    a = np.asarray(im.convert("RGB")).astype(np.float32) / 255
    alpha = np.clip((1 - a.min(axis=2)) * 1.6, 0, 1)            # how far from white
    alpha[alpha < 0.035] = 0
    rgb = np.where(alpha[..., None] > 0, (a - (1 - alpha[..., None])) / np.maximum(alpha[..., None], 1e-3), 1)
    return Image.fromarray((np.dstack([np.clip(rgb, 0, 1), alpha]) * 255).astype(np.uint8), "RGBA")

sprites, n = [], 0
for sheet in sorted(glob.glob(os.path.join(root, "art", "raw", "sheet*.png"))):
    im = Image.open(sheet); W, H = im.size
    for r in range(3):
        for c in range(4):
            cell = lift(im.crop((c * W // 4, r * H // 3, (c + 1) * W // 4, (r + 1) * H // 3)))
            al = np.asarray(cell)[..., 3]
            ys, xs = np.where(al > 40)
            if len(xs) < 800: continue                           # empty cell
            box = (max(xs.min() - 6, 0), max(ys.min() - 6, 0), min(xs.max() + 6, cell.width), min(ys.max() + 6, cell.height))
            sp = cell.crop(box); sp.thumbnail((360, 360), Image.LANCZOS)
            n += 1; name = f"a{n:02d}.webp"
            sp.save(os.path.join(out, name), "WEBP", quality=82, method=6)
            sprites.append([name, sp.width, sp.height])
wash = os.path.join(root, "art", "raw", "wash.png")
if False and os.path.exists(wash):  # the wash is now img/art/wash.jpg, made by hand from art/raw/wash.png
    w = lift(Image.open(wash)); w.thumbnail((1400, 1400)); w.save(os.path.join(out, "wash.webp"), "WEBP", quality=70, method=6)
open(os.path.join(root, "art.js"), "w").write("const ART=" + json.dumps(sprites, separators=(",", ":")) + ";\n")
print(len(sprites), "sprites,", sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out)) // 1024, "KB")
