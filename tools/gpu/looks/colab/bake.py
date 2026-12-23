"""Bakes the light of one ground into three planes with Cycles.

    blender -b --python bake.py -- skardu

Red    direct sun (or floodlights at night), including the angle to the surface
Green  open sky, with light bounced between walls and out of the ground
Blue   sunlight (or floodlight) that arrives after at least one bounce
The game multiplies each plane by its own colour, so one bake serves every weather.
Writes raw/light-<ground>.npy as float32, row 0 being v = 0 like uv-<ground>.bin.
"""
import json
import math
import os
import sys
import time

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import grass
from grass import OUT, SMOKE, gpu, material, mesh_object, world

try:
    import bpy
    from mathutils import Vector
except ImportError:
    bpy = None

ROOT = os.environ.get('LOOKS_ROOT', '/content/looks')
FINAL = 1024 if SMOKE else 4096
# Baked at twice the final size, so shadow edges are smooth, then averaged down.
MASTER = 2048 if SMOKE else int(os.environ.get('LOOKS_BAKE', 8192))
SAMPLES = 64 if SMOKE else int(os.environ.get('LOOKS_SPP', 1024))


def reduce(planes, mask):
    """Averages only the texels that were baked."""
    k = MASTER // FINAL
    if k <= 1:
        return planes, mask
    weight = mask.reshape(FINAL, k, FINAL, k).sum((1, 3))
    planes = [(p * mask).reshape(FINAL, k, FINAL, k).sum((1, 3)) / np.maximum(weight, 1) for p in planes]
    return planes, weight > 0


def read_glb(file):
    data = open(file, 'rb').read()
    length = int.from_bytes(data[12:16], 'little')
    head = json.loads(data[20:20 + length])
    body = 28 + length

    def take(index):
        a = head['accessors'][index]
        view = head['bufferViews'][a['bufferView']]
        kind = {5126: '<f4', 5125: '<u4', 5121: 'u1'}[a['componentType']]
        wide = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        flat = np.frombuffer(data, kind, a['count'] * wide, body + view['byteOffset'])
        return flat.reshape(-1, wide) if wide > 1 else flat
    out = {}
    for node in head['nodes']:
        p = head['meshes'][node['mesh']]['primitives'][0]
        m = {k: take(v) for k, v in p['attributes'].items()}
        m['faces'] = take(p['indices']).reshape(-1, 3)
        out[node['name']] = m
    return out


def compact(m):
    """Keeps only the vertices this mesh uses. Turns y-up into Blender's z-up."""
    used, faces = np.unique(m['faces'], return_inverse=True)
    p = m['POSITION'][used].astype(np.float64)
    uv = m['TEXCOORD_0'][used] if 'TEXCOORD_0' in m else None
    return np.c_[p[:, 0], -p[:, 2], p[:, 1]], faces.reshape(-1, 3), m['COLOR_0'][used, :3] / 255, uv


def check(parts):
    """The face order must agree with the painted normals, or Cycles would light the inside of
    a wall. The game paints a few odd faces the other way round; those are turned here."""
    for name in ('solid', 'decal', 'people', 'field'):
        if name not in parts:
            continue
        m = parts[name]
        a, b, c = (m['POSITION'][m['faces'][:, i]] for i in range(3))
        n = np.cross(b - a, c - a)
        wrong = (n * m['NORMAL'][m['faces'][:, 0]]).sum(1) < -0.2 * np.linalg.norm(n, axis=1)
        if wrong.mean() > 0.05:
            raise RuntimeError(f'{name}: {wrong.sum()} of {len(wrong)} faces are wound the wrong way')
        m['faces'] = np.where(wrong[:, None], m['faces'][:, ::-1], m['faces'])
        print(name, len(wrong), 'triangles,', int(wrong.sum()), 'turned to match their normal')


def bake(ground, SIZE):
    parts = read_glb(f'{ROOT}/in/{ground}.glb')
    info = json.load(open(f'{ROOT}/in/{ground}.json'))
    check(parts)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    gpu(scene)
    scene.cycles.samples = SAMPLES
    # A denoiser would smear light between pieces that only touch on the map, not in the world.
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.max_bounces = scene.cycles.diffuse_bounces = 5
    scene.cycles.sample_clamp_indirect = 4

    def painted(nodes, links):
        paint, surface = nodes.new('ShaderNodeAttribute'), nodes.new('ShaderNodeBsdfDiffuse')
        paint.attribute_name = 'paint'
        links.new(paint.outputs['Color'], surface.inputs['Color'])
        return surface.outputs[0]
    paint = material('paint', painted)
    objects = {}
    for name in ('solid', 'decal', 'people', 'crowns', 'field'):
        if name not in parts:
            continue
        verts, faces, color, uv = compact(parts[name])
        # Near-black paint would starve the bounce; near-white would never settle.
        ob = mesh_object(name, verts, faces, np.clip(color, 0.02, 0.85), uv)
        ob.data.materials.append(paint)
        objects[name] = ob
    receivers = [objects[n] for n in ('solid', 'decal') if n in objects]
    if 'decal' in objects:
        # Window panes hang a finger in front of the wall and must not blacken it.
        for flag in ('visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_shadow'):
            setattr(objects['decal'], flag, False)

    lamps, to_blender = [], lambda x, y, z: Vector((x, -z, y))

    def lamp(kind, energy):
        data = bpy.data.lights.new(kind.lower(), kind)
        data.energy = energy
        ob = bpy.data.objects.new(kind.lower(), data)
        scene.collection.objects.link(ob)
        lamps.append((ob, energy))
        return ob
    if info['lamps']:
        for x, y, z, size in np.array(info['lamps']).reshape(-1, 4):
            # Tall pylons light the ground. The trays under the roof only wash the stand below.
            ob = lamp('POINT', 260000) if size > 10 else lamp('SPOT', 2600)
            ob.location = to_blender(x, y, z)
            ob.data.shadow_soft_size = 1.6 if size > 10 else 0.5
            if size <= 10:
                ob.data.spot_size, ob.data.spot_blend = math.radians(150), 0.7
    else:
        # A surface facing the sun must read exactly 1: energy pi, divided by pi in the pass.
        ob = lamp('SUN', math.pi)
        ob.data.angle = math.radians(1.2)
        ob.rotation_euler = to_blender(*info['sun']).normalized().to_track_quat('Z', 'Y').to_euler()
    sky = world(scene, 1.0)

    image = bpy.data.images.new('light', SIZE, SIZE, alpha=True, float_buffer=True, is_data=True)
    node = paint.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    paint.node_tree.nodes.active = node

    def run(kind, direct, sun_on, sky_on, passes=None):
        """Objects are baked one at a time, because a margin would spill over its neighbours."""
        for ob, energy in lamps:
            ob.data.energy = energy if sun_on else 0
        sky.inputs['Strength'].default_value = 1.0 if sky_on else 0.0
        total, mask = np.zeros((SIZE, SIZE), np.float32), np.zeros((SIZE, SIZE), bool)
        pixels = np.empty(SIZE * SIZE * 4, np.float32)
        for ob in receivers:
            for other in scene.objects:
                other.select_set(other is ob)
            bpy.context.view_layer.objects.active = ob
            began = time.time()
            settings = dict(type=kind, margin=0, use_clear=True, uv_layer='light')
            if passes:
                settings['pass_filter'] = passes
            bpy.ops.object.bake(**settings)
            image.pixels.foreach_get(pixels)
            p = pixels.reshape(SIZE, SIZE, 4)
            hit = p[..., 3] > 0.5
            total[hit] = p[hit][:, :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32)
            mask |= hit
            print(ground, direct, ob.name, f'{hit.mean():.1%} of the map in {time.time() - began:.0f} s', flush=True)
        return total, mask

    sun, mask = run('DIFFUSE', 'direct', True, False, {'DIRECT'})
    # Skylight already counts as direct where the sky is seen, so both passes are needed.
    open_sky, _ = run('DIFFUSE', 'sky', False, True, {'DIRECT', 'INDIRECT'})
    bounce, _ = run('DIFFUSE', 'bounce', True, False, {'INDIRECT'})
    if mask.mean() > 0.97:
        # This build filled the empty texels too. Every lit surface sees a little sky.
        mask = open_sky > 1e-6
    if mask.mean() < 0.2:
        raise RuntimeError('The bake covered only ' + str(mask.mean()))
    (sun, open_sky, bounce), mask = reduce([sun, open_sky, bounce], mask)
    os.makedirs(f'{OUT}/raw', exist_ok=True)
    # Blender keeps the bottom row first and v = 0 at the bottom, so no flip is needed.
    np.save(f'{OUT}/raw/light-{ground}.npy', np.dstack([sun, open_sky, bounce]).astype(np.float16))
    np.save(f'{OUT}/raw/mask-{ground}.npy', mask)


if __name__ == '__main__':
    ground = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[-1]
    if bpy is None:
        # Without Blender this only proves that the exported geometry is sound.
        check(read_glb(f'{ROOT}/in/{ground}.glb'))
    elif os.path.exists(f'{OUT}/raw/mask-{ground}.npy') and os.environ.get('AGAIN') != '1':
        print(ground, 'is already baked')
    else:
        began = time.time()
        try:
            bake(ground, MASTER)
        except (RuntimeError, MemoryError) as error:
            if MASTER <= FINAL:
                raise
            print('Trying again at', FINAL, 'because:', str(error)[:400], flush=True)
            MASTER = FINAL
            bake(ground, FINAL)
        print(ground, f'baked in {time.time() - began:.0f} s', flush=True)
