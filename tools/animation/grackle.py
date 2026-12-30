"""Create or bake a private Blender 4.3 grackle take. Run from the repo root.

blender -b --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 \
    -P tools/animation/grackle.py -- create "$studio/Grackle.blend"
blender -b --disable-autoexec --offline-mode "$studio/Grackle.blend" --python-exit-code 1 \
    -P tools/animation/grackle.py -- bake src/grackle-beat.js
"""
import json
from math import radians
from pathlib import Path
import subprocess
import sys

import bpy
from mathutils import Euler, Matrix, Vector

# Game +Y is up, +Z bill-forward. Blender +Z is up, -Y bill-forward.
AXES = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
BONES = ("Shoulder", "Elbow", "Wrist")
LENGTH = 24
# Local degrees (pitch, sweep, elevation) on the positive X wing.
# Hold span during the power stroke. The shoulder reverses first at 14,
# then the wrist folds during the shorter recovery and extends at the top.
# Qualitative reference for coupled joints: doi:10.3390/biomimetics9090555.
KEYS = {
    0:  (-10, 14, 54,  -4, -18,  8,   9, 28, -15),
    2:  (-11,  7, 50,  -3,  -5, 10,   1, 11,   3),
    5:  ( -8,  1, 27,  -5,  -3,  9,  -5,  4,   7),
    8:  ( -5, -3, -4,  -3,  -2,  4,  -6,  3,   7),
    11: ( -4,  0,-32,   2,  -3,  6,  -3,  5,  12),
    14: (  1, 10,-46,   3, -11,  0,  -3, 16,   6),
    16: ( 10, 22,-38,   5, -29,-11,  -8, 43, -28),
    19: (  9, 36,  4,   5, -58,-12,  14, 78, -31),
    21: (  2, 32, 35,   1, -50, -7,  15, 64, -29),
    23: ( -6, 21, 51,  -2, -30,  3,  12, 40, -23),
}
KEYS[LENGTH] = KEYS[0]

# Fold the hand back to keep the splash beside the breast. At the
# bottom of the flick the elbow lifts first, dragging the hand through
# the surface. Wading sequence: Stanford Birds, Bathing and Dusting.
BATH = {
    0:  ( -6, 51,  28,   8, -45,  14,  -7, 70, -21),
    4:  ( -9, 45,  19,   6, -41,   9,  -5, 62, -10),
    8:  (-12, 44, -17,  -1, -38,  -2,  -2, 64,  -5),
    11: (-11, 47, -41,  -6, -42, -11,   0, 71,  -9),
    13: ( -6, 51, -39,  -9, -49,  -1,   0, 76, -19),
    16: (  2, 58, -17,  -6, -56,  13,  -5, 81, -32),
    20: (  3, 57,  18,   5, -53,  17,  -9, 79, -32),
}
BATH[LENGTH] = BATH[0]
ACTIONS = (("Wingbeat", "beat", KEYS), ("Bath", "bath", BATH))


def basis(bone):
    return bone.bone.matrix_local.to_3x3().transposed() @ AXES


def create(project):
    if project.suffix != ".blend" or project.exists() or project.is_relative_to(Path.cwd()):
        raise ValueError("Choose a new private .blend path outside the checkout")
    parts = json.loads(subprocess.check_output(["node", "tools/animation/grackle-reference.mjs"]))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, LENGTH
    scene.render.fps = 240
    rig = bpy.data.objects.new("Grackle", bpy.data.armatures.new("Grackle wings"))
    scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.show_in_front = True
    rig.data.display_type = 'STICK'
    bpy.ops.object.mode_set(mode='EDIT')
    for side in (-1, 1):
        chain = sorted((p for p in parts if p["joint"] >= 0 and side * p["pivot"][0] > 0),
                       key=lambda p: p["joint"])
        if [p["joint"] for p in chain] != [0, 1, 2]:
            raise ValueError("Wing pivots changed")
        points = [AXES @ Vector(p["pivot"]) for p in chain]
        points.append(AXES @ Vector(max(chain[-1]["vertices"], key=lambda v: side*v[0])))
        parent = None
        for i, p in enumerate(chain):
            b = rig.data.edit_bones.new(BONES[i] + (".R" if side > 0 else ".L"))
            b.head, b.tail = points[i], points[i+1]
            b.parent = parent
            b.use_connect = parent is not None
            parent = b
            p["bone"] = b.name
    bpy.ops.object.mode_set(mode='OBJECT')
    # Rigid weights match the game's parented meshes exactly. Non-wing
    # parts supply a neutral body reference for the animator.
    for p in parts:
        g = bpy.data.meshes.new(p["name"])
        idx = p["triangles"]
        g.from_pydata([AXES @ Vector(v) for v in p["vertices"]], [],
                      [idx[i:i+3] for i in range(0, len(idx), 3)])
        obj = bpy.data.objects.new(p["name"], g)
        scene.collection.objects.link(obj)
        if "bone" in p:
            obj.vertex_groups.new(name=p["bone"]).add(list(range(len(g.vertices))), 1, 'REPLACE')
            obj.modifiers.new("Flight", 'ARMATURE').object = rig
    rig.animation_data_create()
    for name, _, keys in ACTIONS:
        add_action(rig, name, keys)
    rig.animation_data.action = bpy.data.actions["Wingbeat"]
    scene.frame_set(1)
    project.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(project))


def add_action(rig, name, keys):
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data.action = action
    for bone in rig.pose.bones:
        start = 3 * BONES.index(bone.name.split('.')[0])
        side = 1 if bone.name.endswith(".R") else -1
        c = basis(bone)
        for t, channels in keys.items():
            x, y, z = map(radians, channels[start:start+3])
            # Blender XYZ and Three ZYX both compose these as Rz Ry Rx.
            rot = Euler((x, side*y, side*z), 'XYZ').to_matrix()
            bone.rotation_quaternion = (c @ rot @ c.transposed()).to_quaternion()
            bone.keyframe_insert("rotation_quaternion", frame=t+1)
    for curve in action.fcurves:
        curve.modifiers.new('CYCLES')


def sample_action(rig, name):
    rig.animation_data.action = bpy.data.actions[name]
    track = []
    for frame in range(1, LENGTH+2):
        bpy.context.scene.frame_set(frame)
        row = []
        for name in BONES:
            for side in (".R", ".L"):
                bone = rig.pose.bones[name+side]
                local = rig.convert_space(pose_bone=bone, matrix=bone.matrix,
                                          from_space='POSE', to_space='LOCAL')
                xyz, rot, scale = local.decompose()
                if xyz.length > 1e-5 or (scale-Vector((1, 1, 1))).length > 1e-5:
                    raise ValueError(f"{bone.name} at {frame} must be rotation only")
                c = basis(bone)
                x, y, z = (c.transposed() @ rot.to_matrix() @ c).to_euler('XYZ')
                if side == ".R":
                    row.extend((x, y, z))
                elif (Vector(row[-3:]) - Vector((x, -y, -z))).length > 1e-4:
                    raise ValueError(f"Mirror {name} at {frame} before baking")
        track.append([round(v*1000) for v in row])
    if track[0] != track[-1]:
        raise ValueError("First and last wing pose must agree")
    return ''.join('  ' + json.dumps(row) + ',\n' for row in track[:-1])


def bake(out):
    rig = bpy.data.objects["Grackle"]
    source = '// Generated by tools/animation/grackle.py. Local XYZ angles in milliradians.\n'
    for name, export, _ in ACTIONS:
        source += f'export const {export} = [\n' + sample_action(rig, name) + ']\n'
    out.write_text(source)


mode, path = sys.argv[sys.argv.index('--')+1:]
if mode == 'create':
    create(Path(path).resolve())
elif mode == 'bake':
    bake(Path(path).resolve())
else:
    raise ValueError("Choose create or bake")
