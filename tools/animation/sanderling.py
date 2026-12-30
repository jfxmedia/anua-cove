"""Author a private Blender 4.3 take using the current articulated game mesh.

From the checkout, with a fresh studio directory outside the repository:
blender -b --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 \
    -P tools/animation/sanderling.py -- create "$studio/Sanderling.blend"
blender -b --disable-autoexec --offline-mode "$studio/Sanderling.blend" --python-exit-code 1 \
    -P tools/animation/sanderling.py -- bake src/sanderling-action.js
"""
import json
from math import acos, atan2, hypot, pi, radians
from pathlib import Path
import subprocess
import sys

import bpy
from mathutils import Vector

# Joint-local game coordinates. The root converts +Y up to Blender +Z.
# Map the start of the toe roll and the reach preceding foot strike from
# Avise's mid-stride Sanderling photographs (4sand and 8sand). Values are
# authored estimates. Millimetres from hip axis, lift, toe angle in degrees.
SWING = {
    0:  (-28,  0,   0),
    2:  (-31,  7,  15),
    4:  (-31, 17,  49),
    6:  (-28, 22,  94),
    8:  (-23, 22, 129),
    10: (-17, 21, 126),
    13: ( -2, 20,  60),
    16: ( 14, 16,  11),
    19: ( 26, 12, -13),
    22: ( 31,  5,  -9),
    24: ( 28,  0,   0),
}
# Shoulder and hand, local pitch, sweep and elevation in degrees. The
# shoulder leads the reversal and the pointed hand trails on recovery.
FLUSH = {
    0:  (-10,  9,  57,   7, 17, -11),
    2:  (-11,  5,  52,   3,  5,   7),
    5:  ( -8, -3,  25,  -4,  1,   9),
    8:  ( -5, -6,  -6,  -7,  0,   5),
    11: ( -3,  0, -32,  -6,  5,  11),
    13: (  2,  7, -41,  -2,  9,   7),
    15: (  7, 12, -34,   2, 15,  -8),
    18: (  9, 20,   4,  10, 36, -28),
    21: (  2, 18,  41,  15, 29, -23),
    24: (-10,  9,  57,   7, 17, -11),
}
SIDES = ('.R', '.L')


def joint(part, parent=None):
    mesh = None
    if 'vertices' in part:
        mesh = bpy.data.meshes.new(part['name'])
        v, idx = part['vertices'], part['triangles']
        mesh.from_pydata(list(zip(*[iter(v)] * 3)), [], list(zip(*[iter(idx)] * 3)))
    node = bpy.data.objects.new(part['name'], mesh)
    node.parent = parent
    node.location = part['position']
    node.empty_display_size = 0.005
    bpy.context.scene.collection.objects.link(node)
    for child in part['children']:
        joint(child, node)
    return node


def key(name, frame, angles):
    node = bpy.data.objects[name]
    node.rotation_euler = angles
    node.keyframe_insert('rotation_euler', frame=frame + 1)


def create(path):
    if path.suffix != '.blend' or path.exists() or path.is_relative_to(Path.cwd()):
        raise ValueError('Use a fresh private .blend path outside the checkout')
    parts = json.loads(subprocess.check_output(['node', 'tools/animation/sanderling-reference.mjs']))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end, scene.render.fps = 1, 48, 240
    joint(parts).rotation_euler.x = pi / 2
    for side, sign in zip(SIDES, (1, -1)):
        for t, values in FLUSH.items():
            for i, name in enumerate(('Shoulder', 'Hand')):
                x, y, z = map(radians, values[3*i:3*i+3])
                key(name + side, t, (x, sign*y, sign*z))
        # Pose a complete stride. Stance is solved against the moving sand
        # during play. Only the evaluated swing and toe angles are exported.
        upper = bpy.data.objects['Shin' + side].location.length
        lower = bpy.data.objects['Foot' + side].location.length
        stance = {i: (28 - (i - 24) * 56 / 24, 0, 0) for i in range(26, 49, 2)}
        for i, (forward, lift, pitch) in {**SWING, **stance}.items():
            t = i if sign == 1 else (i + 24) % 48
            dz, drop = forward / 1000, (47 - lift) / 1000
            d = hypot(drop, dz)
            a = atan2(-dz, drop) + acos((upper**2 + d*d - lower**2) / (2*upper*d))
            b = -acos((d*d - upper**2 - lower**2) / (2*upper*lower))
            for name, x in zip(('Thigh', 'Shin', 'Foot'), (a, b, radians(pitch) - a - b)):
                key(name + side, t, (x, 0, 0))
                if sign == -1 and t == 0:
                    key(name + side, 48, (x, 0, 0))
    for action in bpy.data.actions:
        for curve in action.fcurves:
            curve.modifiers.new('CYCLES')
    scene.frame_set(1)
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path))


def bake(path):
    objects = bpy.data.objects
    wing, swing = [], []
    root = objects['Sanderling']
    for frame in range(1, 26):
        bpy.context.scene.frame_set(frame)
        angles = []
        for joint_name in ('Shoulder', 'Hand'):
            right, left = [objects[joint_name + side].rotation_euler for side in SIDES]
            if (Vector(right) - Vector((left.x, -left.y, -left.z))).length > 1e-5:
                raise ValueError(f'Mirror {joint_name} at frame {frame} before baking')
            angles.extend(round(v * 1000) for v in right)
        wing.append(angles)
        foot = root.matrix_world.inverted() @ objects['Foot.R'].matrix_world
        pos = foot.to_translation()
        z = pos.z - objects['Thigh.R'].location.z
        swing.append([round(z*10000), round((pos.y - 0.002)*10000), round(foot.to_euler().x*1000)])
    if wing[0] != wing[-1] or swing[0] != [-280, 0, 0] or swing[-1] != [280, 0, 0]:
        raise ValueError('Match wing loop and planted foot endpoints')
    source = '// Generated by tools/animation/sanderling.py. Angles in mrad, offsets in 0.1 mm.\n'
    for name, track in [('flush', wing[:-1]), ('swing', swing)]:
        source += 'export const ' + name + ' = [\n'
        source += ''.join('  ' + json.dumps(row) + ',\n' for row in track) + ']\n'
    path.write_text(source)


mode, out = sys.argv[sys.argv.index('--')+1:]
{'create': create, 'bake': bake}[mode](Path(out).resolve())
