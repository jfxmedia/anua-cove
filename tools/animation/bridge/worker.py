"""Runs only inside a clean, background Blender process."""

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Vector

request = Path(sys.argv[-1])
params = json.loads(request.read_text())
temp = request.parent
scene = bpy.context.scene
rig = bpy.data.objects["Traveler"]
motion = bpy.data.objects["Motion"]


def preview():
    # Isolate the deformed character and fit an orthographic camera to its bounds.
    scene.frame_set(params["frame"])
    deps = bpy.context.evaluated_depsgraph_get()
    bounds = []
    for obj in scene.objects:
        if obj.type == "LIGHT":
            obj.hide_render = True
        if obj.type != "MESH" or obj.hide_render:
            continue
        if obj not in rig.children_recursive and obj.find_armature() != rig:
            obj.hide_render = True
            continue
        mesh = obj.evaluated_get(deps)
        bounds.extend(mesh.matrix_world @ Vector(v) for v in mesh.bound_box)
    if not bounds:
        raise ValueError("No visible skinned character meshes")
    low, high = [Vector([fn(axis) for axis in zip(*bounds)]) for fn in (min, max)]
    center = (low + high) / 2
    offset = Vector(dict(side=(1, 0, 0), rear=(0, -1, 0),
                         top=(0, 0, 1), front=(0, 1, 0))[params["view"]])
    camera = bpy.data.cameras.new("Inspection")
    camera.type = "ORTHO"
    camera.ortho_scale = max(high - low) * 1.5
    view = bpy.data.objects.new("Inspection", camera)
    scene.collection.objects.link(view)
    scene.camera = view
    view.location = center + offset * 5
    view.rotation_euler = (-offset).to_track_quat("-Z", "Y").to_euler()
    sky = bpy.data.worlds.new("Studio")
    sky.color = (0.45, 0.5, 0.55)
    scene.world = sky
    lamp = bpy.data.lights.new("Key", "AREA")
    lamp.energy, lamp.shape, lamp.size = 300, "DISK", 3
    key = bpy.data.objects.new("Key", lamp)
    scene.collection.objects.link(key)
    key.location = center + offset * 2 + Vector((0.8, 0.7, 2))
    key.rotation_euler = (center - key.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.max_bounces = 2
    scene.cycles.use_denoising = False
    scene.render.use_compositing = scene.render.use_sequencer = False
    scene.render.resolution_x, scene.render.resolution_y = 576, 432
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(temp / "preview.png")
    bpy.ops.render.render(write_still=True)


def apply_edits():
    keys = {}
    for edit in params["edits"]:
        name, radius = edit["bone"], edit["radius"]
        for offset in range(-radius, radius + 1):
            f = 1 + (edit["frame"] - 1 + offset) % 64
            scale = 0.5 + 0.5 * math.cos(math.pi * offset / (radius + 1))
            xyz = tuple(math.radians(x) * scale for x in edit["degrees_xyz"])
            for frame in ([1, 65] if f == 1 else [f]):
                if (frame, name) in keys:
                    raise ValueError("Overlapping edits for one bone")
                keys[frame, name] = Euler(xyz).to_quaternion()

    for (frame, name), delta in sorted(keys.items()):
        bone = rig.pose.bones[name]
        if bone.rotation_mode != "QUATERNION":
            raise ValueError(f"{name} must use quaternion keys")
        scene.frame_set(frame)
        bone.rotation_quaternion = (bone.rotation_quaternion @ delta).normalized()
        if not bone.keyframe_insert("rotation_quaternion", frame=frame, group=name):
            raise ValueError("Key insertion failed")
    scene.frame_set(params["edits"][0]["frame"])
    bpy.ops.file.make_paths_absolute()
    bpy.ops.wm.save_as_mainfile(filepath=str(temp / "take.blend"), copy=True,
                                relative_remap=False, compress=True)
    return {"action": params["action"], "keys": len(keys)}


def run():
    task = params["task"]
    if task == "inspect":
        return {"blender": bpy.app.version_string, "rig": rig.name,
                "bones": list(rig.pose.bones.keys()), "fps": scene.render.fps / scene.render.fps_base,
                "actions": {a.name: list(a.frame_range) for a in bpy.data.actions}}
    for obj, suffix in [(rig, ""), (motion, "Motion")]:
        obj.animation_data_create().action = bpy.data.actions[params["action"] + suffix]
    controls = bpy.data.objects.get("Traveler Rigify")
    animation = bpy.data.actions.get(params["action"] + "Controls")
    if controls and animation:
        controls.animation_data_create().action = animation
    if task == "sample":
        samples = {}
        for frame in params["frames"]:
            scene.frame_set(frame)
            samples[frame] = {
                name: [round(x, 6) for x in (rig.matrix_world @ rig.pose.bones[name].head)]
                for name in params["bones"]
            }
        return {"action": params["action"], "positions": samples}
    if task == "preview":
        preview()
    elif task == "edit":
        return apply_edits()
    else:
        raise ValueError(task)


(temp / "result.json").write_text(json.dumps(run(), allow_nan=False))
