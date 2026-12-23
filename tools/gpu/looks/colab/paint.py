"""Winter mountains and trees, and more people for the night stands, with FLUX.2 [klein] 4B.

The model (Apache 2.0, not gated, no account needed) repaints art the game already has. Its
outline is kept from the original, so nothing has to be cut out again. Every picture is
compared with what it came from; one that drifted is replaced by a plain computed version.
The people are invented and stand on a flat key colour.
"""
import sys, time
from common import *

MODEL, REVISION = 'black-forest-labs/FLUX.2-klein-4B', 'e7b7dc27f91deacad38e78976d1f2b499d76a294'
KEY = np.array([0.0, 0.85, 0.15], np.float32)
pipe = None


def brush(prompt, picture=None, size=(1024, 1024), seed=1):
    """One picture, as float RGB."""
    global pipe
    import torch
    from PIL import Image
    if pipe is None:
        from diffusers import Flux2KleinPipeline
        log('Loading', MODEL)
        pipe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, torch_dtype=torch.bfloat16, use_safetensors=True)
        if torch.cuda.get_device_properties(0).total_memory > 30e9:
            pipe.to('cuda')
        else:
            pipe.enable_model_cpu_offload()
        pipe.set_progress_bar_config(disable=True)
    more = {}
    if picture is not None:
        more['image'] = Image.fromarray((np.clip(picture, 0, 1) * 255).astype(np.uint8)).resize(size, Image.LANCZOS)
    out = pipe(prompt=prompt, width=size[0], height=size[1], guidance_scale=1.0, num_inference_steps=4,
               generator=torch.Generator('cpu').manual_seed(seed), **more).images[0]
    return np.asarray(out.convert('RGB')).astype(np.float32) / 255


def likeness(a, b, mask):
    """How well the edges of two pictures agree, -1 to 1, on a small scale of shapes."""
    def edges(x):
        g = cv2.GaussianBlur(x[..., :3].mean(2).astype(np.float32), (0, 0), 2.5)
        return np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1))
    m = cv2.erode((mask > 0.5).astype(np.uint8), np.ones((9, 9))) > 0
    if m.sum() < 500:
        return 0.0
    return float(np.corrcoef(edges(a)[m], edges(b)[m])[0, 1])


def frost(image, alpha, amount=0.75):
    """Snow without a model: on what faces up, more near the top, broken by noise."""
    h, w = alpha.shape
    light = linear(image)
    grey = cv2.GaussianBlur(light.mean(2), (0, 0), 1.2)
    # Rock lit from above is bright just over a dark ledge.
    ledge = grey - np.roll(grey, 5, 0)
    ledge = ledge / max(ledge.std(), 1e-5)
    high = np.linspace(1, 0, h)[:, None]
    cover = smooth(ledge * 0.35 + high * 0.9 + 0.22 * noise((h, w), 60, 5, 1.1) + 0.35 * grey / max(grey.mean(), 1e-5), 0.45, 1.35) * amount
    snow = np.array([0.74, 0.79, 0.88]) * np.clip(0.55 + 0.45 * grey / max(np.percentile(grey, 80), 1e-5), 0.3, 1.1)[..., None]
    return srgb(light * (1 - cover[..., None]) + snow * cover[..., None]).astype(np.float32)


def bleed(image, alpha):
    """Colour under the transparent part, so far-away versions get no dark rim."""
    _, (y, x) = ndimage.distance_transform_edt(alpha < 0.6, return_indices=True)
    return np.dstack([np.where(alpha[..., None] < 0.6, image[y, x], image), alpha])


def winter_range(use_model):
    page = game('world/range.webp')
    q = page.shape[0] // 4
    strip = np.concatenate([page[i * q:(i + 1) * q] for i in range(4)], 1)
    if SMOKE:
        strip = resize_plain(strip, strip.shape[1] // 2, q // 2)
    h, w = strip.shape[:2]
    rgb, alpha = strip[..., :3], strip[..., 3]
    out = frost(rgb, alpha)
    if use_model:
        wide, step = 4 * h, 2 * h
        total, weight = np.zeros_like(rgb), np.zeros((h, w, 1), np.float32)
        ramp = np.sin(np.pi * (np.arange(wide) + 0.5) / wide)[None, :, None].astype(np.float32) ** 2
        kept = 0
        for k, x in enumerate(range(0, w, step)):
            cols = np.arange(x, x + wide) % w
            piece, a = rgb[:, cols], alpha[:, cols]
            sky = piece * a[..., None] + np.array([0.78, 0.81, 0.85]) * (1 - a[..., None])
            new = brush('The same mountain range in deep winter after heavy snowfall. Every slope and ridge is covered in fresh snow, dark rock shows only on '
                        'the steepest cliffs. Overcast soft light, no clouds, plain pale grey sky. Keep the camera, the skyline and every ridge exactly where they are. Photograph.',
                        sky, (2048, 512) if not SMOKE else (1024, 256), seed=11)
            new = cv2.resize(new, (wide, h), interpolation=cv2.INTER_AREA)
            same = likeness(sky, new, a)
            whiter = float(new[a > 0.5].mean() - sky[a > 0.5].mean())
            good = same > 0.22 and whiter > 0.04
            log(f'range {k}: likeness {same:.2f}, whiter by {whiter:.2f}', 'kept' if good else 'replaced')
            kept += good
            total[:, cols] += (new if good else out[:, cols]) * ramp
            weight[:, cols] += ramp
        out = total / np.maximum(weight, 1e-4)
        note('world/range-snow-model', {'pieces_kept': int(kept), 'of': w // step, 'problems': [] if kept else ['model output rejected']})
    result = bleed(out, alpha)
    quarter = w // 4
    save('world/range-snow', np.concatenate([result[:, i * quarter:(i + 1) * quarter] for i in range(4)]))


def resize_plain(image, width, height):
    return cv2.resize(image, (width, height), interpolation=cv2.INTER_AREA)


# Boxes from skarduTrees.ts, x y w h on the 2048 x 1728 page. The horse statue stays as it is.
CUTS = {'poplar': (42, 4, 215, 1020), 'gold': (310, 4, 240, 1020), 'clump': (564, 38, 392, 986), 'broadleaf': (964, 13, 536, 527),
        'apricot': (1508, 4, 536, 536), 'town': (0, 1042, 2048, 682)}


def winter_trees(use_model):
    page = game('world/cutouts.webp')
    out = page.copy()
    for name, (x, y, w, h) in CUTS.items():
        piece = page[y:y + h, x:x + w]
        rgb, alpha = piece[..., :3], piece[..., 3]
        new = frost(rgb, alpha, 0.6)
        if use_model:
            flat = rgb * alpha[..., None] + np.array([0.62, 0.68, 0.76]) * (1 - alpha[..., None])
            scale = (1.0e6 / (w * h)) ** 0.5 if not SMOKE else (2.6e5 / (w * h)) ** 0.5
            size = tuple(int(max(256, round(s * scale / 16) * 16)) for s in (w, h))
            what = 'row of houses and trees with thick snow on every roof, ledge and branch' if name == 'town' else 'tree with fresh snow lying on every branch and leaf'
            drawn = brush(f'The same {what}, after heavy snowfall, soft overcast light. Plain flat blue-grey background. Keep the exact same outline, position and size. Photograph.', flat, size, seed=5)
            drawn = cv2.resize(drawn, (w, h), interpolation=cv2.INTER_AREA if size[0] > w else cv2.INTER_CUBIC)
            same = likeness(flat, drawn, alpha)
            # Background showing inside the old outline means the outline moved.
            stray = float((np.abs(drawn - np.array([0.62, 0.68, 0.76])).max(2) < 0.05)[alpha > 0.9].mean())
            good = same > 0.2 and stray < 0.12
            log(f'{name}: likeness {same:.2f}, stray background {stray:.2f}', 'kept' if good else 'replaced')
            if good:
                new = drawn
        out[y:y + h, x:x + w] = bleed(new.astype(np.float32), alpha)
    save('world/cutouts-snow', out)


PEOPLE = [
    'six different local men aged 20 to 60, some with short beards, wearing plain light grey padded jackets and light grey scarves',
    'three women with loosely draped plain light grey headscarves and light grey coats, and three men in light grey shalwar kameez with grey waistcoats',
    'six different young football fans, men and women, wearing plain light grey hooded sweatshirts, two with plain light grey woollen caps',
    'an old man with a white beard in a light grey shawl, two teenagers in light grey sports jackets, a mother in a light grey headscarf and two men in plain light grey coats',
]


def cut_out(image):
    """Removes the key colour. Returns RGBA with the green spill taken out of the edges."""
    green = image[..., 1] - np.maximum(image[..., 0], image[..., 2])
    alpha = 1 - smooth(green, 0.10, 0.34)
    rgb = image.copy()
    rgb[..., 1] = np.minimum(rgb[..., 1], np.maximum(rgb[..., 0], rgb[..., 2]))
    return np.dstack([rgb, alpha]).astype(np.float32)


def figures(rgba, count=6):
    """Splits a line-up into people. None if it does not hold exactly `count`."""
    solid = rgba[..., 3] > 0.5
    run = np.concatenate([[False], solid.sum(0) > 3, [False]])
    edges = np.flatnonzero(np.diff(run.astype(int)))
    spans = [(a, b) for a, b in edges.reshape(-1, 2) if b - a > rgba.shape[1] * 0.04]
    if len(spans) != count:
        return None
    foot = np.flatnonzero(solid.any(1)).max() + 1
    out = []
    for a, b in spans:
        top = np.flatnonzero(solid[:, a:b].any(1)).min()
        out.append(rgba[max(0, top - 2):foot, a:b])
    return out


def night_crowd():
    """fans-more: 16 x 4 cells of 128 x 256. Rows: seated, cheering, seated, cheering.
    The first two rows are today's fans.webp, so old cell numbers keep their people."""
    cell = (128, 256)
    page = np.zeros((cell[1] * 4, cell[0] * 16, 4), np.float32)
    old = game('world/fans.webp')
    page[:cell[1] * 2] = old
    seated, cheering = [], []
    for k, who in enumerate(PEOPLE):
        for seed in range(6):
            line = brush(f'Studio line-up of {who}. They sit side by side facing the camera with their hands on their knees, on invisible seats, six separate people with a clear '
                         'gap between each of them, full body, same scale. No logos, no text. Perfectly flat bright green chroma key background. Photograph, soft frontal light.', None, (1536, 768), seed=100 * k + seed)
            sit = figures(cut_out(line))
            if sit is None:
                continue
            up = brush('The same six people with the same faces and the same clothes, now standing and celebrating a goal with both arms raised and mouths open, six separate people '
                       'with a clear gap between each of them, full body. Perfectly flat bright green chroma key background.', line, (1536, 768), seed=100 * k + seed)
            cheer = figures(cut_out(up))
            if cheer is not None:
                seated += sit
                cheering += cheer
                log(f'group {k}: six people after {seed + 1} tries')
                break
        else:
            log(f'group {k}: no clean line-up, skipped')
    done = min(16, len(seated))
    for i in range(16):
        for row, people in ((2, seated), (3, cheering)):
            if done == 0:
                page[row * cell[1]:(row + 1) * cell[1]] = old[(row - 2) * cell[1]:(row - 1) * cell[1]]
                continue
            p = people[i % done]
            scale = min((cell[1] - 8) / p.shape[0], (cell[0] - 4) / p.shape[1])
            # Flatten the edge first, so shrinking cannot pull in colour from outside the person.
            small = cv2.resize(bleed(p[..., :3], p[..., 3]), (max(1, round(p.shape[1] * scale)), max(1, round(p.shape[0] * scale))), interpolation=cv2.INTER_AREA)
            y, x = (row + 1) * cell[1] - 3 - small.shape[0], i * cell[0] + (cell[0] - small.shape[1]) // 2
            page[y:y + small.shape[0], x:x + small.shape[1]] = small
    save('world/fans-more', bleed(page[..., :3], page[..., 3]))
    note('world/fans-more-people', {'new_people': done, 'problems': [] if done >= 12 else ['fewer than 12 new people, look before using']})


if __name__ == '__main__':
    began = time.time()
    use_model = '--no-model' not in sys.argv
    if not finished('paint'):
        winter_range(use_model)
        winter_trees(use_model)
        if use_model:
            night_crowd()
        finish('paint', began)
