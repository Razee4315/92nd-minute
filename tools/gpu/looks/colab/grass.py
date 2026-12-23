"""Models two square metres of turf blade by blade and photographs it from above.

    blender -b --python grass.py          path traced in Cycles, the real thing
    python grass.py                       a flat painter for checking everything after it

Three pictures per kind: colour under an even sky (so the dark between the blades is
real), the direction the blades face, and their height. Blades that cross the edge are
repeated on the other side, so the tile has no seam to hide.
"""
import os
import sys
import time

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    import bpy
except ImportError:
    bpy = None

OUT = os.environ.get('LOOKS_OUT', '/content/looks/out')
SMOKE = os.environ.get('LOOKS_SMOKE', '1') == '1'
# Rendered at twice the final size, then reduced.
SIZE = 1024 if SMOKE else int(os.environ.get('LOOKS_GRASS', 4096))
TILE = 2.0
TALLEST = 0.05

# Blades per square metre, height, lean, and colours in linear light: root, tip, dead.
KINDS = {
    'lush': dict(density=44000, height=(0.020, 0.038), lean=1.25, width=(0.0026, 0.0046), nap=0.35,
                 root=(0.012, 0.036, 0.006), tip=(0.105, 0.225, 0.034), dead=(0.27, 0.22, 0.09), straw=0.05, ground=(0.035, 0.026, 0.014)),
    'dry': dict(density=21000, height=(0.018, 0.046), lean=1.35, width=(0.0020, 0.0040), nap=0.1,
                root=(0.07, 0.055, 0.026), tip=(0.21, 0.205, 0.075), dead=(0.42, 0.33, 0.18), straw=0.42, ground=(0.30, 0.235, 0.165)),
}


def blades(kind, seed=92):
    """Returns vertices (n, rows, 2, 3) and colours for every blade, copies over the edge included."""
    k = KINDS[kind]
    rng = np.random.default_rng(seed)
    # The flat painter draws one blade at a time, so it gets fewer and wider ones.
    few = 1 if bpy else 0.3
    n = int(k['density'] * TILE * TILE * few)
    # Tufts: pull part of the blades towards shared centres.
    root = rng.random((n, 2)) * TILE
    tufts = rng.random((n // 14, 2)) * TILE
    pick = rng.integers(0, len(tufts), n)
    tight = rng.random(n) < 0.45
    root[tight] = (tufts[pick] + rng.normal(0, 0.016, (n, 2)))[tight] % TILE
    heading = rng.random(n) * 2 * np.pi
    heading = np.where(rng.random(n) < k['nap'], rng.normal(np.pi / 2, 0.6, n), heading)
    long = rng.uniform(*k['height'], n) * (0.8 + 0.4 * rng.random(n))
    lean = k['lean'] * np.abs(rng.normal(0.55, 0.35, n))
    wide = rng.uniform(*k['width'], n) / few ** 0.75
    t = np.linspace(0, 1, 5)[None, :]
    along = np.stack([np.cos(heading), np.sin(heading)], 1)[:, None]
    side = np.stack([-np.sin(heading), np.cos(heading)], 1)[:, None]
    # A blade rises first and then bows over, like a bent ruler.
    angle = lean[:, None] * t * 1.5
    out = np.cumsum(np.sin(angle), 1) / 5 * long[:, None]
    up = np.cumsum(np.cos(angle), 1) / 5 * long[:, None] - long[:, None] / 5
    taper = wide[:, None] * np.clip(1.15 - t ** 2.2, 0.06, 1) / 2
    middle = root[:, None] + along * out[..., None]
    verts = np.empty((n, 5, 2, 3))
    for s, sign in enumerate((-1, 1)):
        verts[:, :, s, :2] = middle + side * taper[..., None] * sign
        verts[:, :, s, 2] = up + (0.25 * taper if sign > 0 else 0)
    a, b, dead = (np.array(k[c]) for c in ('root', 'tip', 'dead'))
    straw = (rng.random(n) < k['straw'])[:, None, None]
    fresh = a + (b - a) * (t ** 0.8)[..., None]
    old = dead * (0.55 + 0.45 * t)[..., None]
    shade = rng.lognormal(0, 0.22, (n, 1, 1)) * (1 + rng.normal(0, 0.06, (n, 1, 3)))
    color = np.where(straw, old, fresh) * shade
    copies_v, copies_c = [verts], [color]
    edge = 0.07
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            if dx or dy:
                near = ((root[:, 0] > TILE - edge) | (dx > -1)) & ((root[:, 0] < edge) | (dx < 1)) & ((root[:, 1] > TILE - edge) | (dy > -1)) & ((root[:, 1] < edge) | (dy < 1))
                copies_v.append(verts[near] + np.array([dx * TILE, dy * TILE, 0]))
                copies_c.append(color[near])
    return np.concatenate(copies_v), np.concatenate(copies_c)


def store(name, picture):
    os.makedirs(f'{OUT}/raw', exist_ok=True)
    np.save(f'{OUT}/raw/{name}.npy', picture.astype(np.float16))


# ----------------------------------------------------------------- Blender
def gpu(scene):
    """CUDA first: an A100 has no ray tracing cores, and OptiX spends many silent minutes
    compiling before its first picture. Neither is trusted until it has rendered something."""
    print('Setting up Cycles. The first start on a new machine can take a minute or two', flush=True)
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in (('OPTIX', 'CUDA') if os.environ.get('LOOKS_OPTIX') else ('CUDA', 'OPTIX')):
        started = time.time()
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            found = [d for d in prefs.devices if d.type == kind]
            if not found:
                print('Cycles lists no', kind, 'device', flush=True)
                continue
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = 'GPU'
            print('Testing', kind, flush=True)
            if probe(scene):
                print('Cycles uses', kind, [d.name for d in found], f'ready after {time.time() - started:.0f} s', flush=True)
                return kind
            print(kind, 'is listed but rendered nothing', flush=True)
        except (TypeError, RuntimeError) as error:
            print(kind, 'failed:', str(error).strip()[:300], flush=True)
    if not os.environ.get('LOOKS_CPU'):
        raise RuntimeError('Cycles found no working GPU. Pick a GPU runtime, or set LOOKS_CPU=1 to wait for the processor.')
    scene.cycles.device = 'CPU'
    return 'CPU'


def probe(scene):
    """A lit white square must come back white."""
    square = mesh_object('probe', np.array([[-9, -9, 0], [9, -9, 0], [9, 9, 0], [-9, 9, 0]]), np.array([[0, 1, 2, 3]]))
    eye = bpy.data.objects.new('probe eye', bpy.data.cameras.new('probe eye'))
    eye.location = (0, 0, 3)
    scene.collection.objects.link(eye)
    old = scene.render.resolution_x, scene.render.resolution_y, scene.world, scene.camera
    scene.camera = eye
    scene.render.resolution_x = scene.render.resolution_y = 32
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.cycles.samples = 8
    world(scene, 1.0)
    file = f'{OUT}/raw/_probe.exr'
    os.makedirs(os.path.dirname(file), exist_ok=True)
    scene.render.filepath = file
    try:
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(file, check_existing=False)
        channels = image.channels
        pixels = np.empty(32 * 32 * channels, np.float32)
        image.pixels.foreach_get(pixels)
        bpy.data.images.remove(image)
        os.remove(file)
        return pixels[::channels].mean() > 0.3
    finally:
        scene.render.resolution_x, scene.render.resolution_y, scene.world, scene.camera = old
        bpy.data.objects.remove(square)
        bpy.data.objects.remove(eye)


def mesh_object(name, verts, faces, color=None, uv=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], faces.tolist())
    if color is not None:
        paint = me.color_attributes.new(name='paint', type='FLOAT_COLOR', domain='POINT')
        paint.data.foreach_set('color', np.c_[color, np.ones(len(color))].astype(np.float32).ravel())
    if uv is not None:
        layer = me.uv_layers.new(name='light')
        layer.data.foreach_set('uv', uv[faces.ravel()].astype(np.float32).ravel())
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def material(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    nodes, links = m.node_tree.nodes, m.node_tree.links
    out = nodes.new('ShaderNodeOutputMaterial')
    links.new(build(nodes, links), out.inputs['Surface'])
    return m


def world(scene, strength):
    w = bpy.data.worlds.new('sky')
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes.clear()
    back, out = w.node_tree.nodes.new('ShaderNodeBackground'), w.node_tree.nodes.new('ShaderNodeOutputWorld')
    back.inputs['Color'].default_value = (1, 1, 1, 1)
    back.inputs['Strength'].default_value = strength
    w.node_tree.links.new(back.outputs['Background'], out.inputs['Surface'])
    return back


def shoot(scene, samples, denoise=False):
    """Renders and returns linear pixels with the top row first."""
    scene.cycles.samples = samples
    scene.cycles.use_denoising = denoise
    if denoise:
        scene.cycles.denoiser = 'OPENIMAGEDENOISE'
        scene.cycles.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
        scene.cycles.denoising_prefilter = 'ACCURATE'
    file = f'{OUT}/raw/_shot.exr'
    os.makedirs(os.path.dirname(file), exist_ok=True)
    scene.render.filepath = file
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(file, check_existing=False)
    pixels = np.empty(SIZE * SIZE * image.channels, np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(SIZE, SIZE, -1)[::-1, :, :3].copy()
    bpy.data.images.remove(image)
    os.remove(file)
    return pixels


def path_trace(kind):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    gpu(scene)
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.pixel_filter_type = 'BOX'
    scene.render.resolution_x = scene.render.resolution_y = SIZE
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.color_depth = '32'
    world(scene, 1.0)

    v, c = blades(kind)
    n = len(v)
    first = np.arange(n)[:, None, None] * 10 + np.arange(4)[None, :, None] * 2
    faces = (first + np.array([0, 1, 3, 2])).reshape(-1, 4)
    ob = mesh_object('blades', v.reshape(-1, 3), faces, np.repeat(c[:, :, None], 2, 2).reshape(-1, 3))

    def leaf(nodes, links):
        paint = nodes.new('ShaderNodeAttribute')
        paint.attribute_name = 'paint'
        top, through, mix = nodes.new('ShaderNodeBsdfDiffuse'), nodes.new('ShaderNodeBsdfTranslucent'), nodes.new('ShaderNodeMixShader')
        links.new(paint.outputs['Color'], top.inputs['Color'])
        links.new(paint.outputs['Color'], through.inputs['Color'])
        mix.inputs[0].default_value = 0.3
        links.new(top.outputs[0], mix.inputs[1])
        links.new(through.outputs[0], mix.inputs[2])
        return mix.outputs[0]
    ob.data.materials.append(material('leaf', leaf))
    s = TILE * 1.2
    ground = mesh_object('ground', np.array([[-s, -s, 0], [2 * s, -s, 0], [2 * s, 2 * s, 0], [-s, 2 * s, 0]]), np.array([[0, 1, 2, 3]]))

    def soil(nodes, links):
        b = nodes.new('ShaderNodeBsdfDiffuse')
        b.inputs['Color'].default_value = (*KINDS[kind]['ground'], 1)
        return b.outputs[0]
    ground.data.materials.append(material('soil', soil))

    eye = bpy.data.cameras.new('eye')
    eye.type = 'ORTHO'
    eye.ortho_scale = TILE
    eye.clip_end = 5
    camera = bpy.data.objects.new('eye', eye)
    camera.location = (TILE / 2, TILE / 2, 1)
    scene.collection.objects.link(camera)
    scene.camera = camera

    store(f'grass-{kind}-color', shoot(scene, 64 if SMOKE else int(os.environ.get('LOOKS_SPP', 1024)), denoise=True))

    def facing(nodes, links):
        geometry, scale, glow = nodes.new('ShaderNodeNewGeometry'), nodes.new('ShaderNodeVectorMath'), nodes.new('ShaderNodeEmission')
        scale.operation = 'MULTIPLY_ADD'
        scale.inputs[1].default_value = scale.inputs[2].default_value = (0.5, 0.5, 0.5)
        links.new(geometry.outputs['Normal'], scale.inputs[0])
        links.new(scale.outputs['Vector'], glow.inputs['Color'])
        return glow.outputs[0]

    def height(nodes, links):
        geometry, split, scale, glow = (nodes.new(t) for t in ('ShaderNodeNewGeometry', 'ShaderNodeSeparateXYZ', 'ShaderNodeMath', 'ShaderNodeEmission'))
        scale.operation = 'DIVIDE'
        scale.inputs[1].default_value = TALLEST
        links.new(geometry.outputs['Position'], split.inputs[0])
        links.new(split.outputs['Z'], scale.inputs[0])
        links.new(scale.outputs[0], glow.inputs['Color'])
        return glow.outputs[0]
    for name, build in (('normal', facing), ('height', height)):
        for o in (ob, ground):
            o.data.materials[0] = material(name, build)
        store(f'grass-{kind}-{name}', shoot(scene, 16 if SMOKE else 128))


# ------------------------------------------------------------ flat painter
def flat_paint(kind):
    import cv2
    from scipy import ndimage
    v, c = blades(kind)
    px = SIZE / TILE
    order = np.argsort(v[:, -1, 0, 2])
    color = np.ones((SIZE, SIZE, 3), np.float32) * np.array(KINDS[kind]['ground'], np.float32)
    height, normal = np.zeros((SIZE, SIZE), np.float32), np.dstack([np.zeros((SIZE, SIZE, 2), np.float32), np.ones((SIZE, SIZE), np.float32)])
    p = v[..., :2] * px * 16
    p[..., 1] = SIZE * 16 - p[..., 1]
    p = np.round(p).astype(np.int32)
    for row in range(4):
        # Row by row is close enough to back to front, because upper rows are higher.
        for i in order:
            quad = np.array([p[i, row, 0], p[i, row, 1], p[i, row + 1, 1], p[i, row + 1, 0]])
            cv2.fillConvexPoly(color, quad, c[i, row + 1].tolist(), cv2.LINE_8, 4)
            cv2.fillConvexPoly(height, quad, float(v[i, row + 1, 0, 2] / TALLEST), cv2.LINE_8, 4)
            step = v[i, row + 1, 0] - v[i, row, 0]
            m = np.array([-step[0] * step[2], -step[1] * step[2], step[0] ** 2 + step[1] ** 2 + 1e-9])
            cv2.fillConvexPoly(normal, quad, (m / np.linalg.norm(m)).tolist(), cv2.LINE_8, 4)
    # Something for the shade between the blades.
    around = ndimage.gaussian_filter(height, 5 * SIZE / 2048, mode='wrap')
    color *= np.clip(0.75 + (height - around) * 2.2, 0.25, 1.1)[..., None]
    store(f'grass-{kind}-color', color)
    store(f'grass-{kind}-height', np.repeat(height[..., None], 3, 2))
    store(f'grass-{kind}-normal', normal * 0.5 + 0.5)


if __name__ == '__main__':
    began = time.time()
    done = f'{OUT}/done/grass'
    if os.path.exists(done):
        print('grass is already done')
    else:
        for each in KINDS:
            if not os.path.exists(f'{OUT}/raw/grass-{each}-height.npy'):
                (path_trace if bpy else flat_paint)(each)
                print(each, 'modelled', flush=True)
        os.makedirs(os.path.dirname(done), exist_ok=True)
        with open(done, 'w') as f:
            f.write(f'{time.time() - began:.0f} s {"cycles" if bpy else "flat painter"}\n')
        print(f'grass finished in {time.time() - began:.0f} s', flush=True)
