"""Skies, reflections and light colours for sunny, rain and snow, and night reflections.

sky/<weather>    the dome above the mountains. Across: once round, in the turn of karakoram.ts,
                 with the sun where the game's sun is. Down: v = 1 / (1 + rise), zenith on top.
env/<weather>    a small all-round picture for reflections on players, ball and goal posts,
                 in the layout three.js expects, zenith on top, mountains and pitch included.
sky/sky.json     brightness ranges and the matching light colours
Pictures store sqrt(light / range), so bright clouds and dark rock both survive eight bits.
"""
import json, time
from common import *

# How bright an open white surface looks under each sky, on the scale of air.sky in the game.
SKIES = {'sunny': 0.52, 'rain': 0.50, 'snow': 0.80, 'night': 0}
FLOOR = {'sunny': (0.42, 0.33, 0.22), 'rain': (0.20, 0.17, 0.12), 'snow': (0.62, 0.65, 0.70), 'night': (0.05, 0.10, 0.03)}
SUN_TURN = (np.arctan2(-SUN[0], SUN[2]) / (2 * np.pi)) % 1   # turn t looks towards (-sin, cos)
LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)


def sample(pano, turn, elevation):
    """Looks up an equirect picture. turn in 0..1, elevation in radians."""
    h, w = pano.shape[:2]
    wrapped = np.concatenate([pano[:, -4:], pano, pano[:, :4]], 1)
    x = (turn % 1) * w - 0.5 + 4
    y = np.clip((0.5 - elevation / np.pi) * h - 0.5, 0, h - 1)
    return cv2.remap(wrapped, x.astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR)


def coded(light, top):
    grain = (np.random.default_rng(3).random(light.shape[:2]) - 0.5)[..., None] / 255
    return np.clip(np.sqrt(np.clip(light / top, 0, 1)) + grain, 0, 1)


def load(weather):
    pano = cv2.imread(asset(weather + '_sky'), cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR)[..., ::-1].astype(np.float32)
    h, w = pano.shape[:2]
    luma = pano @ LUMA
    upper = luma[:h // 2]
    small = cv2.resize(upper, (512, 128), interpolation=cv2.INTER_AREA)
    y, x = np.unravel_index(np.argmax(ndimage.gaussian_filter(small, 1.2, mode='wrap')), small.shape)
    height = 90 * (1 - (y + 0.5) / 128)
    pano = np.roll(pano, int(round((SUN_TURN - (x + 0.5) / 512) * w)), 1)
    return pano, height


def ambient(pano, clip):
    """Light on a level white surface from the whole sky, without the sun itself."""
    small = cv2.resize(np.minimum(pano, clip), (512, 256), interpolation=cv2.INTER_AREA)[:128]
    e = (np.arange(128, 0, -1) - 0.5) / 256 * np.pi
    weight = np.sin(e) * np.cos(e)
    return (small * weight[:, None, None]).sum((0, 1)) / (weight.sum() * 512)


def stadium():
    """Night reflections: dark stands, lit roof edges and four pylons, which make boots and ball gleam."""
    h, w = 256, 512
    e = (0.5 - (np.arange(h) + 0.5) / h)[:, None] * 180
    t = ((np.arange(w) + 0.5) / w * 360)[None]
    out = np.ones((h, w, 3), np.float32) * np.array([0.010, 0.014, 0.022])
    out[np.broadcast_to((e > 0) & (e < 17), (h, w))] = (0.10, 0.10, 0.09)
    out[np.broadcast_to((e > 17) & (e < 22), (h, w))] = (0.18, 0.19, 0.19)
    trays = (np.abs(e - 21) < 0.9) & ((t % 12) < 4)
    out[np.broadcast_to(trays, (h, w))] = (4.5, 4.7, 4.9)
    for turn in (54, 126, 234, 306):
        out[np.broadcast_to((np.abs(e - 25) < 2.2) & (np.abs(t - turn) < 3), (h, w))] = (14, 15, 16)
    return out


def main():
    sizes = (2048, 512) if SMOKE else (4096, 1024)
    info = {}
    strip = game('world/range.webp')
    q = strip.shape[0] // 4
    hills = np.concatenate([strip[i * q:(i + 1) * q] for i in range(4)], 1)
    hills = np.dstack([linear(hills[..., :3]), hills[..., 3]]).astype(np.float32)
    for weather, target in SKIES.items():
        if weather == 'night':
            # The night dome in the game is already right. Only its reflections were missing.
            lit = stadium()
            ground = np.array(FLOOR['night'], np.float32) * 0.8
            a, e = np.meshgrid(((np.arange(256) + 0.5) / 256 - 0.5) * 2 * np.pi, (0.5 - (np.arange(128) + 0.5) / 128) * np.pi)
            around = np.where(e[..., None] < 0, ground, sample(lit, np.arctan2(-np.cos(a), np.sin(a)) / (2 * np.pi) % 1, e))
            save('env/night', coded(around, float(around.max())))
            info['night'] = {'env_range': round(float(around.max()), 4)}
            continue
        pano, height = load(weather)
        if weather in ('rain', 'snow'):
            # Breaks of blue and orange near the horizon belong to another valley.
            h = pano.shape[0]
            e = (0.5 - (np.arange(h) + 0.5) / h) * 180
            band = pano[(e > 18) & (e < 34)].mean((0, 1))
            grey = band * np.array([0.97, 1.0, 1.04]) * (LUMA @ band) / (LUMA @ (band * np.array([0.97, 1.0, 1.04])))
            far = (1 - smooth(e, 6, 26))[:, None, None]
            pano = (pano * (1 - far) + grey * far).astype(np.float32)
            luma = (pano @ LUMA)[..., None]
            pano = luma * np.array([0.97, 1.0, 1.05], np.float32) * 0.6 + pano * 0.4
        level = np.percentile((pano[:pano.shape[0] // 2] @ LUMA)[::4, ::4], 97)
        clip = 3.0 * level
        shade = ambient(pano, clip)
        gain = target / float(shade @ LUMA)
        pano, shade = np.minimum(pano, clip * 2) * gain, shade * gain
        w, h = sizes
        rise = 1 / ((np.arange(h) + 0.5) / h) - 1
        turn, up = np.meshgrid((np.arange(w) + 0.5) / w, np.arctan(rise))
        dome = sample(pano, turn, up)
        # Past 2.4 the game's film curve is white anyway, and the blue needs the steps.
        top = float(np.clip(np.percentile(dome, 99.7), 1e-3, 2.4))
        save('sky/' + weather, coded(dome, top), tiles=False)
        across = np.abs(dome[:, 0] - dome[:, -1]).mean() / max(np.abs(np.diff(dome, axis=1)).mean(), 1e-6)

        # Reflections: x and z as three.js reads an equirect picture.
        ew, eh = 256, 128
        a, e = np.meshgrid(((np.arange(ew) + 0.5) / ew - 0.5) * 2 * np.pi, (0.5 - (np.arange(eh) + 0.5) / eh) * np.pi)
        turn = np.arctan2(-np.cos(a), np.sin(a)) / (2 * np.pi) % 1
        wide = cv2.resize(pano, (1024, 512), interpolation=cv2.INTER_AREA)
        around = sample(wide, turn, e)
        horizon = sample(wide, turn, np.full_like(e, np.radians(2)))
        tall = (np.pi / 2) * 502 / 2048
        v = 1 - (np.tan(np.clip(e, -1.5, 1.5)) + 0.022) / tall
        rock = cv2.remap(np.concatenate([hills, hills[:, :8]], 1), (turn * hills.shape[1]).astype(np.float32), (np.clip(v, 0, 0.997) * q).astype(np.float32), cv2.INTER_AREA)
        tint = np.clip(shade / 0.5, 0, 2) if weather in ('rain', 'snow') else np.array([1.1, 1.0, 0.9])
        cover = (rock[..., 3:] * (v > 0)[..., None])
        around = around * (1 - cover) + (rock[..., :3] * tint * 0.8 + horizon * 0.2) * cover
        ground = np.array(FLOOR[weather], np.float32) * (1.0 if weather == 'sunny' else 0.8)
        around = np.where(e[..., None] < 0, ground, around)
        env_top = float(min(np.percentile(around, 99.9), 4.0))
        save('env/' + weather, coded(around, env_top))
        low, mid, high = (sample(pano, np.linspace(0, 1, 256)[None], np.full((1, 256), np.radians(d))).mean((0, 1)) for d in (3, 18, 60))
        info[weather] = {'range': round(top, 4), 'env_range': round(env_top, 4), 'sun_height': round(float(height), 1), 'join': round(float(across), 2),
                         'sky_light': shade.round(4).tolist(), 'haze': low.round(4).tolist(), 'mid': mid.round(4).tolist(), 'high': high.round(4).tolist()}
        note('sky/' + weather, {**info[weather], 'blown': round(float((dome >= top).mean()), 4), 'problems': [p for p, bad in (('visible join', across > 2.5), ('blown highlights', (dome >= top).mean() > 0.06)) if bad]})
        log(weather, json.dumps(info[weather]))
    with open(path('sky', 'sky.json'), 'w') as f:
        json.dump(info, f, indent=1)


if __name__ == '__main__':
    began = time.time()
    if not finished('sky'):
        main()
        finish('sky', began)
