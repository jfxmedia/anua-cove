"""Make a non-destructive Rigify control layer for the Traveler in Blender 4.3."""

import bpy
from mathutils import Vector


_DIGITS = {
    ("Fingers" if name=="Middle" and i==1 else "Tips" if name=="Middle" and i==2 else name+str(i)): f"{target}.{i:02d}"
    for name,target in zip(("Index","Middle","Ring","Little","Thumb"),("f_index","f_middle","f_ring","f_pinky","thumb"))
    for i in range(1,4)
}
_TRUNK = {
    "Hips": "spine",
    "Spine": "spine.001",
    "Chest": "spine.003",
    "Neck": "spine.004",
    "Head": "spine.006",
}
_TORSO_FK = {
    "Hips": "spine_fk",
    "Spine": "spine_fk.001",
    "Chest": "spine_fk.003",
    "Neck": "neck",
    "Head": "head",
}
_ARMS = {"Clavicle": "shoulder", "Arm": "upper_arm", "Elbow": "forearm", "Hand": "hand"}
_LEGS = {"Thigh": "thigh", "Knee": "shin", "Foot": "foot", "Toe": "toe"}


def _fit(meta, armature):
    # glTF joint origins are authoritative. Blender's imported bone tails can
    # point straight up even in bent limbs. This traveler faces +Y, left at -X.
    joints = {b.name: b.head_local.copy() for b in armature.data.bones}
    bpy.ops.object.mode_set(mode="EDIT")
    bones = meta.data.edit_bones
    if "face" in bones:
        for name in reversed(["face"] + [b.name for b in bones["face"].children_recursive]):
            bones.remove(bones[name])
    # Match the game's three torso segments and one neck segment.
    for child, parent, extra in (
        ("spine.003", "spine.001", "spine.002"),
        ("spine.006", "spine.004", "spine.005"),
    ):
        bones[child].parent = bones[parent]
        bones[child].use_connect = True
        bones.remove(bones[extra])

    def chain(names, side, tip):
        ends = [joints[name + side] for name in names] + [tip]
        for i, target in enumerate(names.values()):
            bone = bones[target + ("." + side if side else "")]
            bone.head, bone.tail = ends[i], ends[i + 1]
            if not side:
                bone.align_roll(Vector((0, 1, 0)))
            elif target == "shoulder":
                bone.align_roll(Vector((0, 0, 1)))

    chain(_TRUNK, "", joints["Locks"] + Vector((0, 0, 0.07)))
    for side, sign in [("L", -1), ("R", 1)]:
        bones.remove(bones["breast." + side])
        bones.remove(bones["pelvis." + side])
        chain(_ARMS, side, joints["Fingers" + side])
        for k in range(5):
            names = list(_DIGITS)[3*k:3*k+3]
            a,b,c = [joints[n+side] for n in names]
            if k < 4:
                palm = bones[f"palm.{k+1:02d}.{side}"]
                palm.head, palm.tail = joints["Hand"+side].lerp(a,.22), a
            targets = {n:_DIGITS[n] for n in names}
            chain(targets,side,c+(c-b)*.88)
            for t in targets.values():
                bones[t+"."+side].align_roll(Vector((.888*sign,.194,.417)))
        foot, toe = joints["Foot" + side], joints["Toe" + side]
        forward = (toe - foot).xy.to_3d().normalized()
        chain(_LEGS, side, toe + 0.07 * forward)
        heel = bones["heel.02." + side]
        center = foot.xy.to_3d() - 0.03 * forward
        offset = 0.04 * sign * forward.cross(Vector((0, 0, 1)))
        heel.head, heel.tail = center - offset, center + offset
    bpy.ops.object.mode_set(mode="OBJECT")


def _controls(rig, armature):
    # In the shortened spine, Rigify puts the shoulders on the blend pivot.
    # They must track the full chest rotation like the skinned clavicles.
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    bones = rig.data.edit_bones
    for side in "LR":
        for prefix in ("ORG-shoulder.", "shoulder."):
            bones[prefix + side].parent = bones["spine_fk.003"]
    # The spine FK chain pivots from the chest. Give each control a hidden
    # readout in glTF axes to avoid transferring Rigify's spline twist.
    for name, target in _TORSO_FK.items():
        bone = bones.new("MCH-Travel-" + name)
        bone.head = armature.data.bones[name].head_local
        bone.tail = armature.data.bones[name].tail_local
        bone.matrix = armature.data.bones[name].matrix_local
        bone.parent = bones[target]
        bone.use_deform = False
        bone.hide = True
    bpy.ops.object.mode_set(mode="OBJECT")

    # The game has rigid bone lengths. Rigify's distance limit alone can still
    # let Blender's IK solver compress a folded calf by several centimetres.
    for side in "LR":
        for name in ("upper_arm_parent.", "thigh_parent."):
            rig.pose.bones[name + side]["IK_Stretch"] = 0.0
    for bone in rig.pose.bones:
        for constraint in bone.constraints:
            if constraint.type == "IK":
                constraint.use_stretch = False
    for collection in rig.data.collections_all:
        if collection.name.endswith(("(Tweak)", "(FK)")):
            collection.is_visible = False
    # The three spine FK controls normally live with non-exported tweaks.
    for name in _TORSO_FK.values():
        rig.data.collections_all["Torso"].assign(rig.data.bones[name])
    rig.show_in_front = True
    rig.update_tag()


def _link(rig, armature, prop, names, side=""):
    rig[prop] = 0.0
    rig.id_properties_ui(prop).update(
        min=0.0, max=1.0, description="Blend Traveler keys toward the Rigify pose"
    )
    for name, target in names.items():
        joint = armature.pose.bones[name + side]
        copy = joint.constraints.new("COPY_ROTATION")
        copy.name = "Rigify"
        copy.target = rig
        # ORG preserves unsplit limb segments.
        copy.subtarget = f"ORG-{target}.{side}" if side else "MCH-Travel-" + name
        origin = rig.data.bones[copy.subtarget].head_local
        if (joint.bone.head_local - origin).length > 1e-5:
            raise ValueError(f"Misaligned Rigify joint {joint.name}")
        copy.target_space = "LOCAL_OWNER_ORIENT" if side else "POSE"
        copy.owner_space = "LOCAL" if side else "POSE"
        driver = copy.driver_add("influence").driver
        driver.type = "AVERAGE"
        variable = driver.variables.new()
        variable.targets[0].id = rig
        variable.targets[0].data_path = f'["{prop}"]'


def create_rig(armature):
    """Fit a new rig in armature space and restore object-mode selection."""
    if "rigify" not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module="rigify")
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.object.armature_human_metarig_add()
    meta = bpy.context.object
    _fit(meta, armature)
    if "FINISHED" not in bpy.ops.pose.rigify_generate():
        raise RuntimeError("Rigify generation failed")
    # Use built-in controls and properties, with no embedded UI script on open.
    if meta.data.rigify_rig_ui:
        bpy.data.texts.remove(meta.data.rigify_rig_ui)
    rig = meta.data.rigify_target_rig
    rig.name = "Traveler Rigify"
    meta.hide_set(True)
    _controls(rig, armature)
    _link(rig, armature, "Torso", _TRUNK)
    for side in "LR":
        _link(rig, armature, "Arm." + side, _ARMS, side)
        _link(rig, armature, "Digits." + side, _DIGITS, side)
        _link(rig, armature, "Leg." + side, _LEGS, side)
    bpy.ops.object.select_all(action="DESELECT")
    armature.select_set(True)
    bpy.context.view_layer.objects.active = armature
    bpy.context.view_layer.update()
    return rig


def sync_controls(rig, armature, action):
    """Match FK controls to every key of an unmodified Traveler action."""
    bones = rig.pose.bones
    torso = bones["torso"]
    torso["neck_follow"] = torso["head_follow"] = 1.0
    mapping = _TORSO_FK.copy()
    for side in "LR":
        for parent in ("upper_arm_parent.", "thigh_parent."):
            bones[parent + side]["IK_FK"] = 1.0
        for name, target in (_ARMS | _LEGS).items():
            suffix = "." if name == "Clavicle" else "_fk."
            mapping[name + side] = target + suffix + side
    for group in rig.data.collections_all:
        if group.name.endswith(("(IK)", "(FK)")):
            group.is_visible = group.name.endswith("(FK)")
    rig.update_tag()

    controls = bpy.data.actions.new(action.name + "Controls")
    controls.use_fake_user = True
    rig.animation_data_create().action = controls
    armature.animation_data_create().action = action
    source = armature.pose.bones
    previous, reference = {}, {}
    for frame in range(int(action.frame_range[0]), int(action.frame_range[1]) + 1):
        bpy.context.scene.frame_set(frame)
        reference[frame] = {name: source[name].matrix.copy() for name in mapping}
        # Cancel imported bone roll and recover armature-space joint rotations.
        delta = {
            name: (source[name].matrix @ source[name].bone.matrix_local.inverted()).to_quaternion()
            for name in mapping
        }
        for name, control in mapping.items():
            # The chest pivot splits FK in two. The lower half works down
            # toward the hips. The upper half works up toward the head.
            parent = source[name].parent
            if name == "Hips":
                parent = source["Spine"]
            elif name in ("Spine", "Chest"):
                parent = None
            q = delta[parent.name].inverted() @ delta[name] if parent else delta[name]
            pb = bones[control]
            rest = pb.bone.matrix_local.to_quaternion()
            local = (rest.inverted() @ q @ rest).normalized()
            if name in previous and previous[name].dot(local) < 0:
                local.negate()
            previous[name] = local
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = local
            pb.keyframe_insert("rotation_quaternion", frame=frame, group=control)
        # The control overlay follows the chest pivot. None of this translation
        # reaches the 52-bone game rig or the actor's physics root.
        torso.location = source["Chest"].head - source["Chest"].bone.head_local
        torso.keyframe_insert("location", frame=frame, group=torso.name)
    for curve in controls.fcurves:
        for key in curve.keyframe_points:
            key.interpolation = "LINEAR"
    _check_takeover(rig, source, reference, action.name)
    return controls


def _check_takeover(rig, source, reference, name):
    """Switch fully to FK and check the skinned matrices before saving."""
    groups = ("Arm.L", "Arm.R", "Leg.L", "Leg.R", "Torso")
    for group in groups:
        rig[group] = 1.0
    rig.update_tag()
    error = 0.0
    for frame, expected in reference.items():
        bpy.context.scene.frame_set(frame)
        for joint, matrix in expected.items():
            diff = matrix - source[joint].matrix
            error = max(error, *(row.length for row in diff))
    for group in groups:
        rig[group] = 0.0
    rig.update_tag()
    bpy.context.view_layer.update()
    print(f"{name} max Rigify takeover matrix error {error:.7f}")
    if error > 1e-4:
        raise ValueError("FK controls do not match the source action")
