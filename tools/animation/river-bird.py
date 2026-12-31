"""Create a private Blender 4.3 project, then sample the editable wing actions.

Run from the repository root with a new studio directory outside the checkout.

blender -b --factory-startup --offline-mode --disable-autoexec --python-exit-code 1 \
  -P tools/animation/river-bird.py -- create "$studio/RiverBirds.blend"
blender -b --offline-mode --disable-autoexec "$studio/RiverBirds.blend" --python-exit-code 1 \
  -P tools/animation/river-bird.py -- bake src/river-bird-action.js

For a forest take, append "canopy" after each output path. Use a new
Canopy.blend and bake it to src/canopy-bird-action.js.
For a sea take append "seabirds" after each output path, using a fresh
Seabirds.blend and src/seabird-action.js.
"""
import json
from math import pi, radians
from pathlib import Path
import subprocess
import sys

import bpy
from mathutils import Vector

# Local shoulder and wrist pitch, sweep and elevation (degrees).
# The compact wing carries power into a quick shallow recovery. The
# flycatcher opens farther, flexes at the wrist and hangs near the top.
# Individual timings are artistic choices. The game controls cadence.
ACTIONS = {
    'kingfisher': {
        0: (-9, 7, 52, 9, 22, -13),
        2: (-11, 4, 43, 5, 13, -1),
        5: (-9, -3, 10, 0, 4, 12),
        9: (0, -5, -41, 0, 0, 10),
        11: (8, -1, -52, 2, 8, 5),
        14: (13, 8, -29, 11, 24, -15),
        17: (11, 14, 11, 16, 36, -28),
        21: (-3, 10, 44, 13, 31, -21),
        24: (-9, 7, 52, 9, 22, -13),
    },
    'kiskadee': {
        0: (-12, 12, 67, 7, 16, -10),
        3: (-13, 1, 45, 4, 3, 6),
        6: (-7, -8, 8, 1, -3, 11),
        10: (2, -8, -42, -2, 5, 6),
        12: (13, 0, -52, 5, 12, -12),
        15: (18, 17, -18, 18, 38, -36),
        18: (11, 22, 34, 19, 45, -39),
        21: (-4, 18, 62, 13, 35, -25),
        24: (-12, 12, 67, 7, 16, -10),
    },
}


# Smaller tanagers flex their wrists late on recovery. The trogon carries
# a broader surface through a steadier, less folded return. Degrees per
# joint, at the same 24 sample positions as the two creek birds.
CANOPY = {
    'tanager': {
        0: (-13, 10, 58, 8, 17, -11),
        3: (-15, 1, 46, 3, 4, 6),
        7: (-8, -7, 5, 0, -2, 13),
        11: (3, -6, -43, 1, 5, 9),
        13: (14, 0, -54, 8, 15, -4),
        16: (22, 17, -17, 19, 44, -39),
        18: (14, 23, 16, 22, 50, -46),
        21: (-3, 16, 50, 14, 38, -31),
        24: (-13, 10, 58, 8, 17, -11),
    },
    'trogon': {
        0: (-9, 8, 52, 7, 13, -9),
        3: (-11, 1, 42, 3, 4, 1),
        6: (-8, -5, 12, 1, 0, 9),
        10: (2, -6, -36, 0, 2, 8),
        12: (8, -1, -45, 3, 10, -1),
        15: (16, 11, -25, 11, 25, -21),
        18: (11, 18, 15, 14, 32, -29),
        21: (-3, 14, 43, 12, 24, -20),
        24: (-9, 8, 52, 7, 13, -9),
    },
}


# The pelican drives a much deeper downstroke on departure. The
# frigatebird flexes its long outer primaries on the recovery stroke.
SEABIRDS = {
    'pelican': {
        0: (-7, 8, 47, 8, 18, -12),
        3: (-9, 4, 35, 4, 9, -3),
        6: (-5, -2, 4, 0, 1, 5),
        10: (2, -5, -29, 1, 2, 11),
        12: (6, -3, -36, 3, 5, 9),
        15: (13, 3, -23, 8, 16, -10),
        18: (16, 11, 7, 12, 25, -27),
        21: (3, 12, 36, 13, 24, -23),
        24: (-7, 8, 47, 8, 18, -12),
    },
    'frigatebird': {
        0: (-6, 5, 32, 4, 10, -11),
        3: (-8, 1, 23, 0, 5, 0),
        6: (-5, -3, 4, -3, 2, 6),
        10: (1, -4, -24, 0, 3, 9),
        12: (5, -2, -29, 2, 6, 7),
        15: (8, 3, -17, 7, 13, -11),
        18: (8, 8, 6, 10, 20, -25),
        21: (-1, 9, 25, 8, 17, -19),
        24: (-6, 5, 32, 4, 10, -11),
    },
}


def joint(item, parent, prefix):
    mesh = None
    if 'vertices' in item:
        mesh = bpy.data.meshes.new(item['name'])
        points, faces = item['vertices'], item['indices']
        mesh.from_pydata(list(zip(*[iter(points)]*3)), [], list(zip(*[iter(faces)]*3)))
    node = bpy.data.objects.new(prefix + item['name'], mesh)
    bpy.context.scene.collection.objects.link(node)
    node.parent = parent
    node.location = item['position']
    node.rotation_mode = 'XYZ'
    node.empty_display_size = 0.004
    for child in item['children']:
        joint(child, node, prefix)
    return node


def create(path):
    if path.suffix != '.blend' or path.exists() or path.is_relative_to(Path.cwd()):
        raise ValueError('Use a new private .blend path outside this checkout')
    birds = json.loads(subprocess.check_output(['node', 'tools/animation/river-bird-reference.mjs', *family]))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end, scene.render.fps = 1, 24, 240
    for i, bird in enumerate(birds):
        species = bird['name']
        prefix = species + '.'
        root = joint(bird, None, prefix)
        root.rotation_euler.x = pi / 2
        root.location.y = i * 0.32
        for frame, values in ACTIONS[species].items():
            for name, pose in [('Shoulder', values[:3]), ('Hand', values[3:])]:
                x, y, z = map(radians, pose)
                for side, sign in [('R', 1), ('L', -1)]:
                    node = bpy.data.objects[prefix + name + '.' + side]
                    node.rotation_euler = (x, sign * y, sign * z)
                    node.keyframe_insert('rotation_euler', frame=frame + 1)
    for action in bpy.data.actions:
        for curve in action.fcurves:
            curve.modifiers.new('CYCLES')
    scene.frame_set(1)
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path))


def bake(path):
    source = '// Generated by tools/animation/river-bird.py. Local shoulder and wrist angles in mrad.\n'
    for species in ACTIONS:
        rows = []
        for frame in range(1, 26):
            bpy.context.scene.frame_set(frame)
            row = []
            for name in ['Shoulder', 'Hand']:
                prefix = species + '.' + name + '.'
                a, b = [bpy.data.objects[prefix + s].rotation_euler for s in ['R', 'L']]
                if (Vector(a) - Vector((b.x, -b.y, -b.z))).length > 1e-5:
                    raise ValueError(f'Mirror {species} {name} at frame {frame}')
                row.extend(round(v * 1000) for v in a)
            rows.append(row)
        if rows[0] != rows[-1]:
            raise ValueError(f'Close the {species} wing loop')
        source += 'export const ' + species + ' = [\n'
        source += ''.join('  ' + json.dumps(row) + ',\n' for row in rows[:-1])
        source += ']\n'
    path.write_text(source)


mode, output, *family = sys.argv[sys.argv.index('--') + 1:]
if family == ['canopy']:
    ACTIONS = CANOPY
elif family == ['seabirds']:
    ACTIONS = SEABIRDS
elif family:
    raise ValueError('Expected canopy, seabirds or no family')
{'create': create, 'bake': bake}[mode](Path(output).resolve())
