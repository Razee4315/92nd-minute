"""Pitch surfaces, weather masks, and cloth and skin detail.

Everything here either tiles or covers the whole 120 x 75 m field once. Colours are matched
to the art they replace, so the paint colours in the game stay as they were chosen.
"""
import time
from common import *

# The pitch lies still and so does the afternoon sun, so relief can be painted in for
# phones. soilHeader in skarduPitch.ts turns earth by the matrix (.8 .6 -.6 .8).
def painted_sun(normal, turned):
    # The second coordinate of the pitch runs towards -z.
    x, y = SUN[0], -SUN[2]
    if turned:
        x, y = 0.8 * x - 0.6 * y, 0.6 * x + 0.8 * y
    # Image rows run with v, and "up" in a normal map is -row.
    light = normal[..., 0] * x - normal[..., 1] * y + normal[..., 2] * SUN[1]
    return np.clip(light / SUN[1], 0.25, 2.2)


def unpack(nor):
    n = nor * 2 - 1
    return n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-5)


def detail(normal, height):
    """Normal x and y with height in blue. z is rebuilt in the shader."""
    h = np.clip((height - np.percentile(height, 1)) / max(np.percentile(height, 99) - np.percentile(height, 1), 1e-5), 0, 1)
    return np.dstack([normal[..., :2] * 0.5 + 0.5, h])


def laid(picture, repeat, shift, turn):
    """The scan repeated over the tile, moved and turned by quarter turns, so it still tiles."""
    size = SIZE // repeat
    small = np.rot90(resize(picture, size, size), turn)
    if picture.ndim == 3 and picture.shape[2] == 3 and picture.min() < -0.2:
        # A turned normal has to turn its directions too.
        x, y = small[..., 0], small[..., 1]
        for _ in range(turn):
            x, y = -y, x
        small = np.dstack([x, y, small[..., 2]])
    whole = np.tile(small, (repeat, repeat) + (1,) * (picture.ndim - 2))
    return np.roll(resize(whole.astype(np.float32), SIZE, SIZE), shift, (0, 1))


def soil():
    """Four metres of packed earth: fine grit everywhere, stones only here and there."""
    grit, sand = scan('soil', 'diff'), scan('soil2', 'diff')
    ng, ns = unpack(scan('soil', 'nor')), unpack(scan('soil2', 'nor'))
    hg, hs, ao = scan('soil', 'disp'), scan('soil2', 'disp'), scan('soil', 'ao')
    grit, sand = grit / grit.mean((0, 1)), sand / sand.mean((0, 1))
    # Three layouts of the same stones at half size and less, each showing through its own clouds.
    ways = [(3, (311, 97), 0), (4, (53, 401), 1), (5, (207, 640), 3)]
    clouds = [noise((SIZE, SIZE), SIZE / 5, seed, 1.5) for seed in (31, 32, 33)]
    weight = np.exp(3.2 * np.stack(clouds, -1))
    weight /= weight.sum(-1, keepdims=True)
    mix_of = lambda p: sum(laid(p, *w) * (weight[..., k] if p.ndim == 2 else weight[..., k:k + 1]) for k, w in enumerate(ways))
    # Most of a pitch is trodden smooth. Stones gather in drifts.
    stony = smooth(0.62 * noise((SIZE, SIZE), SIZE / 3, 41, 1.7) + 0.5 * noise((SIZE, SIZE), SIZE / 14, 42, 1.2), 0.15, 1.5)
    stony = 0.16 + 0.84 * stony
    base = (3, (0, 0), 2)
    color = laid(sand, *base) * (1 - stony[..., None]) + mix_of(grit) * stony[..., None]
    n = np.dstack([(laid(ns, *base)[..., :2] * 0.55 * (1 - 0.5 * stony[..., None]) + mix_of(ng)[..., :2] * stony[..., None]), np.ones((SIZE, SIZE))])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    h = laid(hs, *base) * 0.3 + mix_of(hg) * stony
    shade = 1 - (1 - mix_of(ao)) * 0.45 * stony
    color = color * np.array([0.30, 0.235, 0.165]) * shade[..., None] * (1 + 0.6 * (painted_sun(n, True) - 1))[..., None]
    color = color * (1 + 0.05 * noise((SIZE, SIZE), SIZE / 40, 43, 0.9))[..., None]
    old = linear(game('world/earth.webp')[..., :3])
    # Scans have broad light and dark blotches that repeat visibly on a 100 m pitch.
    # Drifts of stones may differ in grain but not in brightness, or they repeat across the pitch.
    broad = blur(color, SIZE / 55)
    color = color / broad ** 0.9 * color.mean((0, 1)) ** 0.9
    spread = float((old / old.mean((0, 1))).mean(2).std())
    color = match(color, old.mean((0, 1)), spread * 1.05)
    save('pitch/earth', srgb(color), tiles=True)
    save('pitch/earth-detail', detail(n, h), tiles='data')


def grass():
    for kind, name, old in (('lush', 'grass', 'grass.webp'), ('dry', 'drygrass', 'world/drygrass.webp')):
        color, normal, height = (np.load(path('raw', f'grass-{kind}-{k}.npy')).astype(np.float32) for k in ('color', 'normal', 'height'))
        if color.shape[0] != SIZE:
            color, normal, height = (resize(x, SIZE, SIZE) for x in (color, normal, height))
        broad = blur(color, SIZE / 7)
        color = color / broad * color.mean((0, 1))
        if kind == 'dry':
            save('pitch/' + name, srgb(match(color, linear(game(old)[..., :3]).mean((0, 1)))), tiles=True)
        else:
            # stage.ts reads raw green around 0.41 as brightness; red and blue now carry hue.
            raw = game(old)[..., 1]
            g = color / color.mean((0, 1))
            # Straw seen through a green multiplier would turn magenta, so keep a third of the hue.
            g = g[..., 1:2] + 0.35 * (g - g[..., 1:2])
            save('pitch/' + name, np.clip(raw.mean() * (1 + (g - 1) * (raw.std() / raw.mean()) / g[..., 1].std()), 0, 1), tiles=True)
        save(f'pitch/{name}-detail', detail(unpack(normal), height[..., 0]), tiles='data')


def snow():
    fresh, trod = scan('snow', 'diff'), scan('trodden', 'diff')
    n, nt = unpack(scan('snow', 'nor')), unpack(scan('trodden', 'nor'))
    h = scan('snow', 'disp')
    def white(c, n, tone):
        # Any dent that stands out here is seen sixty times across the pitch: keep only the grain.
        c = np.clip(c / blur(c, SIZE / 110), 0.80, 1.2) * c.mean((0, 1))
        n = np.dstack([np.clip(n[..., :2] - blur(n[..., :2], SIZE / 110), -0.3, 0.3), n[..., 2:]])
        shade = np.clip(1 + 0.5 * (painted_sun(n, True) - 1), 0.84, 1.16)
        # Shadows in snow are blue.
        lit = match(c, (tone, tone, tone)) * shade[..., None]
        return lit * np.stack([1 - 0.10 * np.clip(1 - shade, 0, 1), np.ones_like(shade), 1 + 0.10 * np.clip(1 - shade, 0, 1)], 2)
    save('pitch/snow', srgb(np.clip(white(fresh, n, 0.72), 0, 0.96)), tiles=True)
    save('pitch/snow-trodden', srgb(np.clip(white(trod, nt, 0.52), 0, 0.96)), tiles=True)
    save('pitch/snow-detail', detail(n, h), tiles='data')


def masks():
    """Whole-field maps. One pixel of 2048 x 1280 is 6 cm."""
    w, h = (1024, 640) if SMOKE else (2048, 1280)
    x, z = np.meshgrid((np.arange(w) + 0.5) / w * 120 - 7.5, (np.arange(h) + 0.5) / h * 75 - 37.5)
    far = np.abs(x - 52.5)
    # Where people run: goalmouths, the middle, the keeper's walk and the assistants' lines.
    mouth = np.exp(-((far - 51) / 5.5) ** 2 - (z / 5.5) ** 2)
    spot = np.exp(-((far - 41.5) / 1.1) ** 2 - (z / 1.1) ** 2)
    middle = np.exp(-((x - 52.5) / 7) ** 2 - (z / 7) ** 2)
    lane = np.exp(-((np.abs(z) - 35.6) / 0.9) ** 2) * (np.sign(z) * (x - 52.5) > -4)
    play = np.exp(-((far - 22) / 26) ** 2 - (z / 21) ** 2)
    trod = np.clip(mouth + 0.7 * spot + 0.45 * middle + 0.5 * lane + 0.28 * play, 0, 1)
    cloud = lambda size, seed, power=1.6: cv2.resize(noise((h, w), size * w / 2048, seed, power), (w, h))

    # Skardu soil. Same channels as worn.webp: thin grass, trodden earth, surviving chalk.
    old = game('world/worn.webp')[..., :3].astype(np.float32)
    old = cv2.resize(old, (w, h), interpolation=cv2.INTER_CUBIC)
    # Push the old outline around at many scales, then break it up. Real patches have no border.
    dx, dy = 26 * w / 2048 * cloud(180, 1), 26 * w / 2048 * cloud(180, 2)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    patches = cv2.remap(cv2.GaussianBlur(old[..., 0], (0, 0), 9 * w / 2048), xx + dx, yy + dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    grass_left = np.clip(patches * 0.8 + 0.10 * cloud(60, 3, 1.1) + 0.05 * cloud(400, 4), 0, 1) * (1 - 0.85 * smooth(trod, 0.15, 0.7))
    worn = np.dstack([grass_left, np.clip(0.55 * old[..., 1] + 0.6 * trod + 0.05 * cloud(90, 5), 0, 1), np.clip(old[..., 2] + 0.06 * cloud(40, 6, 1.0), 0, 1)])
    save('pitch/worn', worn)

    # Weather for every pitch. Red: how soon a puddle stands here. Green: how far snow is
    # trodden down to the ground. Blue: wear and slow colour drift, 0.5 is neutral.
    low = 0.5 + 0.24 * cloud(260, 7, 2.1) + 0.05 * cloud(40, 8, 1.3)
    # A pitch is crowned, so water runs off the middle and stands in worn places and at the edge.
    puddle = np.clip(low + 0.22 * trod + 0.10 * smooth(np.abs(z), 18, 34) - 0.10, 0, 1)
    steps = np.clip(smooth(trod, 0.06, 0.75) + 0.16 * cloud(34, 9, 1.0) * (0.3 + trod), 0, 1)
    save('pitch/weather', np.dstack([puddle, steps, np.clip(0.5 + 0.10 * cloud(500, 10, 1.9) + 0.05 * cloud(70, 11, 1.4) + 0.32 * trod, 0, 1)]))


def cloth_and_skin():
    """Close-up relief for replays and celebrations. Computer only."""
    size = 512
    y, x = np.mgrid[0:size, 0:size] / size
    # A 64 mm swatch of sports mesh: knitted ribs with rows of small eyelets.
    across, down = 40, 32
    row = np.floor(y * down)
    u, v = (x * across + 0.5 * (row % 2)) % 1 - 0.5, (y * down) % 1 - 0.5
    eyelet = np.exp(-((u / 0.24) ** 2 + (v / 0.26) ** 2) ** 1.5)
    rib = np.abs(np.sin(np.pi * x * across * 2)) ** 0.6 * (0.75 + 0.25 * np.cos(2 * np.pi * (y * down * 2 + 0.3 * np.sin(2 * np.pi * x * across))))
    h = 0.00016 * rib - 0.00055 * eyelet
    n = normal_from_height(h.astype(np.float32), 0.064)
    save('detail/fabric', np.dstack([n[..., :2] * 0.5 + 0.5, 1 - 0.6 * eyelet]), tiles='data')
    # 40 mm of skin: pores joined by fine lines.
    rng = np.random.default_rng(7)
    points = rng.random((2600, 2)) * size
    from scipy.spatial import cKDTree
    wrapped = np.concatenate([points + np.array([a, b]) * size for a in (-1, 0, 1) for b in (-1, 0, 1)])
    d, _ = cKDTree(wrapped).query(np.dstack(np.mgrid[0:size, 0:size]).reshape(-1, 2), k=2)
    near, second = d[:, 0].reshape(size, size), d[:, 1].reshape(size, size)
    lines = np.exp(-((second - near) / 1.3) ** 2)
    pore = np.exp(-(near / 1.4) ** 2)
    h = -0.00003 * lines - 0.00005 * pore + 0.000012 * noise((size, size), 40, 12, 1.2)
    n = normal_from_height(h.astype(np.float32), 0.04)
    save('detail/skin', np.dstack([n[..., :2] * 0.5 + 0.5, np.clip(1 - 0.5 * pore - 0.25 * lines, 0, 1)]), tiles='data')


if __name__ == '__main__':
    began = time.time()
    if not finished('surfaces'):
        soil()
        grass()
        snow()
        masks()
        cloth_and_skin()
        finish('surfaces', began)
