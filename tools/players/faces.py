"""Installs repainted face atlases and measures the skin so bodies match.

Run after tools/art/generate.mjs has made artifacts/art/face-*.png:
    python tools/players/faces.py
Prints the toneHex / bodyResidual pairs for HEAD_CALIBRATION in src/rosterIdentities.ts.
"""
import numpy as np
from PIL import Image, ImageFilter

IDS = 'm001 m007 m010 m019 m021 m026 m300 m301'.split()
# Pull the two most orange complexions back towards neutral daylight skin.
SATURATION = {'m010': 0.80, 'm021': 0.82, 'm301': 0.9, 'm300': 0.9, 'm007': 0.92}
linear = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)

def mean(img, *boxes):
    a = linear(np.asarray(img.convert('RGB').resize((1024, 1024)), float) / 255)
    return np.median(np.concatenate([a[y0:y1, x0:x1].reshape(-1, 3) for x0, x1, y0, y1 in boxes]), 0)

cloth = mean(Image.open('public/players/fabric.webp'), (70, 230, 225, 305))
print('body skin, linear', cloth.round(4))
for name in IDS:
    img = Image.open(f'artifacts/art/face-{name}.png').convert('RGB')
    size = 2048 if False else 1024
    img = img.resize((size, size), Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.1, 45, 2))
    k = SATURATION.get(name, 1)
    if k != 1:
        a = np.asarray(img, float)
        y = (a @ [0.299, 0.587, 0.114])[..., None]
        # Skin only: leave the dark hair and the mouth atlas alone.
        x, h = np.meshgrid(np.arange(size) / size, np.arange(size) / size)
        w = np.clip((y - 40) / 50, 0, 1) * (h < 0.58)[..., None]
        img = Image.fromarray(np.uint8(np.clip(a + (y + (a - y) * k - a) * w, 0, 255)))
    img.save(f'public/players/{name}_head.webp', quality=90, method=6)
    skin = mean(img, (375, 420, 300, 350), (604, 649, 300, 350), (90, 200, 470, 495))
    ratio = skin / cloth
    top = max(1.0, ratio.max() if ratio.max() < 1.35 else ratio.max())
    tone = np.minimum(1, ratio)
    residual = np.maximum(1, ratio)
    print(name, '0x%02x%02x%02x' % tuple(np.round(srgb(tone) * 255).astype(int)), residual.round(3).tolist(), 'luma', round(float(skin @ [0.2126, 0.7152, 0.0722]), 3))
