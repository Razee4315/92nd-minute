"""Export the menu photography to public/ui as WebP.

Run from the project root after generating artifacts/art:
  python tools/art/export-ui.py
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

art, out = Path('artifacts/art'), Path('public/ui')
out.mkdir(parents=True, exist_ok=True)

def save(source, name, width, quality=74, crop=None):
    image = Image.open(art / f'{source}.png').convert('RGB')
    if crop:
        w, h = image.size
        image = image.crop([round(v) for v in (crop[0] * w, crop[1] * h, crop[2] * w, crop[3] * h)])
    height = round(image.height * width / image.width)
    if width != image.width:
        image = image.resize((width, height), Image.LANCZOS)
    image.save(out / f'{name}.webp', quality=quality, method=6)

# Backgrounds: one file for large screens, a lighter one for phones.
for name in ('home-wide', 'boot', 'dressing', 'result-win', 'result-loss'):
    save(name, name, 1672, 76)
    save(name, f'{name}-s', 1100, 68)
save('home-tall', 'home-tall', 960, 72)

# Cards are shown at 420 CSS pixels or less.
for name in ('mode-league', 'mode-freekick', 'mode-break', 'mode-film'):
    save(name, name, 720, 70)
for name in ('ground-skardu', 'ground-night', 'ground-valley'):
    save(name, name, 720, 72)
save('ground-skardu', 'draw', 1536, 72)
save('mode-league', 'league', 1536, 72)

# The cut-out trophy has saturated scraps along its outline. Drop any
# strongly coloured pixel near the edge, then smooth the outline.
trophy = np.array(Image.open(art / 'trophy.png').convert('RGBA')).astype(float)
rgb, alpha = trophy[..., :3], trophy[..., 3]
near = np.array(Image.fromarray(alpha.astype('uint8')).filter(ImageFilter.MinFilter(23))) < 250
spread = rgb.max(-1) - rgb.min(-1)
gold = (rgb[..., 0] > rgb[..., 1]) & (rgb[..., 1] > rgb[..., 2]) & (spread < 170)
wood = np.arange(alpha.shape[0])[:, None] > 960
alpha[near & (spread > 85) & ~(gold | wood)] = 0
mask = Image.fromarray(alpha.astype('uint8'))
mask = mask.filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1.3))
clean = Image.fromarray(np.dstack([rgb, np.array(mask)]).astype('uint8'), 'RGBA')
clean = clean.crop(clean.getbbox()).resize((round(620 * clean.getbbox()[2] / clean.getbbox()[3]), 620), Image.LANCZOS)
clean.save(out / 'trophy.webp', quality=82, method=6)

for path in sorted(out.glob('*.webp')):
    print(path.name, Image.open(path).size, f'{path.stat().st_size / 1024:.0f} kB')
