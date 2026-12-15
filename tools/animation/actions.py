"""Blender 4.3. Round-trip Traveler through editable local quaternion actions."""
import json
from math import pi
from pathlib import Path
import sys

import bpy
from mathutils import Euler, Quaternion, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
ASSETS = Path("public/assets").resolve()
BASIS = Quaternion((1, 0, 0), pi / 2)
SAMPLES = range(1, 66)


def quat(xyzw):
    x, y, z, w = xyzw
    return Quaternion((w, x, y, z))


def basis(bone):
    # glTF joints have unit bind rotations. Blender's imported bones each
    # have their own roll and Y axis. Conjugate in that bone's rest frame.
    return bone.bone.matrix_local.to_quaternion().inverted() @ BASIS


def action(obj, name):
    a = bpy.data.actions.new(name)
    a.use_fake_user = True
    obj.animation_data_create().action = a
    return a


def pose(armature, root, name, samples, from_game):
    bones = armature.pose.bones
    body, motion = action(armature, name), action(root, name + "Motion")
    previous = {}
    for frame, sample in zip(SAMPLES, samples, strict=True):
        root.location = BASIS @ Vector(sample["position"])
        root.rotation_quaternion = BASIS @ quat(sample["orientation"]) @ BASIS.inverted()
        root.keyframe_insert("location", frame=frame)
        root.keyframe_insert("rotation_quaternion", frame=frame)
        for joint, values in sample["rotation"].items():
            bone = bones[joint]
            c = basis(bone)
            q = c @ quat(values) @ c.inverted()
            if joint in previous and previous[joint].dot(q) < 0:
                q.negate()
            previous[joint] = q
            bone.rotation_quaternion = q
            bone.keyframe_insert("rotation_quaternion", frame=frame, group=joint)

    # Verify the whole rig in world space before shaping hands and feet.
    error = 0
    for frame in SAMPLES:
        bpy.context.scene.frame_set(frame)
        for key, pos in samples[frame-1]["check"].items():
            delta = armature.matrix_world @ bones[key].head - BASIS @ Vector(pos)
            error = max(error, delta.length)
    print(f"{name} max joint error {error*1000:.5f} mm")
    if error > 0.00005:
        raise ValueError("Check glTF rest axes, origins and import scale")

    if not from_game:
        shape_extremities(bones)
    for clip in (body, motion):
        for curve in clip.fcurves:
            for key in curve.keyframe_points:
                key.interpolation = 'LINEAR'


def shape_extremities(bones):
    # Shape the paddle, relax the fingertips on recovery, and release the
    # toes after the outward press. The wrist follows the forearm with a
    # short delay. Envelope supports overlap across the insweep.
    def envelope(t, start, peak, end):
        u = min(1, max(0, min((t-start)/(peak-start), (end-t)/(end-peak))))
        return u*u*(3-2*u)

    for frame in SAMPLES:
        bpy.context.scene.frame_set(frame)
        t = (frame-1)/64
        load = envelope(t, .105, .275, .407)
        relax = envelope(t, .302, .404, .555)
        press = envelope(t, .427, .620, .765)
        finish = envelope(t, .654, .805, .97)
        for side, s in (("L", -1), ("R", 1)):
            def shape(joint, rx, ry, rz):
                bone = bones[joint + side]
                c = basis(bone)
                delta = Euler((rx, s*ry, s*rz)).to_quaternion()
                bone.rotation_quaternion = bone.rotation_quaternion @ c @ delta @ c.inverted()
                bone.keyframe_insert("rotation_quaternion", frame=frame, group=bone.name)
            shape("Hand", .038*load-.027*relax, .018*load, -.023*relax)
            shape("Fingers", .085*load+.04*relax, .031*load, -.052*load)
            shape("Tips", .115*load+.059*relax, .028*load, -.04*load)
            shape("Toe", .104*press-.069*finish, .027*press, 0)


def dress(armature):
    for obj in armature.children:
        mat = bpy.data.materials.new(obj.name + " fabric" if obj.name in {"shirt", "shorts"} else obj.name)
        mat.use_nodes = True
        graph = mat.node_tree
        bsdf = graph.nodes.get("Principled BSDF")
        bsdf.inputs["Roughness"].default_value = .72
        image = graph.nodes.new("ShaderNodeTexImage")
        image.location = (-530, 240)
        image.image = bpy.data.images.load(str(ASSETS / (obj.name + ".webp")))
        image.image.pack()
        graph.links.new(image.outputs["Color"], bsdf.inputs["Base Color"])
        if obj.name in {"hair", "brows"}:
            graph.links.new(image.outputs["Alpha"], bsdf.inputs["Alpha"])
        obj.data.materials.clear()
        obj.data.materials.append(mat)


def create(project, data):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(ASSETS / "traveler.glb"))
    scene = bpy.context.scene
    armature = bpy.data.objects["Armature"]
    armature.name = "Traveler"
    for obj in list(scene.objects):
        if obj != armature and obj.parent != armature:
            bpy.data.objects.remove(obj, do_unlink=True)
    dress(armature)
    scene.frame_start, scene.frame_end, scene.render.fps = 1, 64, 40
    for title, f in [("Reach", 1), ("Catch", 14), ("Insweep", 23), ("Load knees", 34),
                     ("Press", 45), ("Glide", 57), ("Loop seam", 65)]:
        scene.timeline_markers.new(title, frame=f)
    root = bpy.data.objects.new("Motion", None)
    root.rotation_mode = 'QUATERNION'
    root.empty_display_size = .10
    scene.collection.objects.link(root)
    armature.parent = root
    for bone in armature.pose.bones:
        bone.rotation_mode = 'QUATERNION'
    for name, samples in data["reference"].items():
        pose(armature, root, name, samples, data["fromGame"])
    armature.animation_data.action = bpy.data.actions["Surface"]
    root.animation_data.action = bpy.data.actions["SurfaceMotion"]
    scene.frame_set(34)
    from rigify_fit import create_rig, sync_controls
    rig = create_rig(armature)
    rig.parent = root
    for name in ("Dive", "Surface"):
        root.animation_data.action = bpy.data.actions[name + "Motion"]
        sync_controls(rig, armature, bpy.data.actions[name])
    rig.hide_set(True)
    armature.show_in_front = False
    armature.data.display_type = 'STICK'
    # Side elevation. A studio light rig is included for F12 and turntable checks.
    camera = bpy.data.cameras.new("Profile")
    camera.type, camera.ortho_scale = 'ORTHO', 3.0
    scene.camera = bpy.data.objects.new("Profile", camera)
    scene.collection.objects.link(scene.camera)
    scene.camera.rotation_euler = (pi/2, 0, pi/2)
    # A pelvis constraint follows the dive and keeps the camera level.
    scene.camera.location = (4, .14, 0)
    follow = scene.camera.constraints.new("COPY_LOCATION")
    follow.target, follow.subtarget = armature, "Hips"
    follow.use_x = follow.use_y = False
    for title, pos, energy in [("Key", (2, 2, 3), 280), ("Rim", (-1, -2, 1), 170)]:
        data = bpy.data.lights.new(title, "AREA")
        data.energy, data.shape, data.size = energy, "DISK", 2.5
        lamp = bpy.data.objects.new(title, data)
        scene.collection.objects.link(lamp)
        lamp.location = pos
        lamp.rotation_euler = (-lamp.location).to_track_quat('-Z', 'Y').to_euler()
    scene.world = bpy.data.worlds.new("Overcast")
    scene.world.color = (.32, .38, .42)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = 960, 540
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.shading.color_type = 'TEXTURE'
                space.overlay.show_floor = space.overlay.show_extras = False
                rv = space.region_3d
                rv.view_rotation = scene.camera.rotation_euler.to_quaternion()
                rv.view_location, rv.view_distance = (0, .14, -.22), 2.15
                rv.view_perspective = 'ORTHO'
    scene.frame_set(34)
    bpy.ops.wm.save_as_mainfile(filepath=str(project), compress=True)


if __name__ == "__main__":
    mode, project, ref, out = sys.argv[sys.argv.index("--")+1:]
    if mode == "create":
        create(Path(project), json.loads(Path(ref).read_text()))
    else:
        from export_clips import bake
        bake(Path(out))
