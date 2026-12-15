"""Export just the two rotation clips. Preserve the game's original joint hierarchy."""
import json
import os
from pathlib import Path
import struct
from tempfile import NamedTemporaryFile

import bpy
from mathutils import Quaternion, Vector
from actions import ASSETS, SAMPLES, basis

LIMBS = {part + side for side in "LR" for part in
         ("Clavicle", "Arm", "Elbow", "Hand", "Fingers", "Tips", "Thigh", "Knee", "Foot", "Toe")}


def rotations(armature, name):
    scene = bpy.context.scene
    armature.animation_data.action = bpy.data.actions[name]
    bpy.data.objects["Motion"].animation_data.action = bpy.data.actions[name + "Motion"]
    rig = bpy.data.objects["Traveler Rigify"]
    rig.animation_data.action = bpy.data.actions[name + "Controls"]
    tracks = {key: [] for key in sorted(LIMBS)}
    for frame in SAMPLES:
        scene.frame_set(frame)
        for key, track in tracks.items():
            bone = armature.pose.bones[key]
            # Sample evaluated transforms, including any active Rigify corrections.
            local = armature.convert_space(pose_bone=bone, matrix=bone.matrix,
                                            from_space='POSE', to_space='LOCAL')
            xyz, rot, scale = local.decompose()
            if xyz.length > .0001 or (scale-Vector((1, 1, 1))).length > .0001:
                raise ValueError(f"{name} {key} at {frame}: disable stretch and translation")
            c = basis(bone)
            q = (c.inverted() @ rot @ c).normalized()
            if track and track[-1].dot(q) < 0:
                q.negate()
            if track and track[-1].dot(q) < .90:
                raise ValueError(f"{name} {key} at {frame}: check for pose discontinuity")
            track.append(q)
    for key, track in tracks.items():
        if abs(track[0].dot(track[-1])) < .999999:
            raise ValueError(f"{name} {key}: seam keys 1 and 65 must agree")
        track[-1] = track[0].copy()
    return tracks


def bake(out):
    armature = bpy.data.objects["Traveler"]
    original = (ASSETS / "traveler.glb").read_bytes()
    size, = struct.unpack_from("<I", original, 12)
    source = json.loads(original[20:20+size])
    skin = source["skins"][0]
    nodes = [source["nodes"][i] for i in skin["joints"]]
    if skin["joints"] != list(range(len(nodes))) or set(armature.pose.bones.keys()) != {n["name"] for n in nodes}:
        raise ValueError("Avatar skeleton changed. Refit and check the joint map.")
    data = bytearray()
    doc = {"asset": {"version": "2.0", "generator": "Anua Cove / Blender"},
           "scene": 0, "scenes": [{"nodes": [skin["skeleton"]]}], "nodes": nodes,
           "animations": [], "bufferViews": [], "accessors": []}

    def accessor(values, count, kind, **bounds):
        index = len(doc["accessors"])
        packed = struct.pack(f"<{len(values)}f", *values)
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(data), "byteLength": len(packed)})
        doc["accessors"].append({"bufferView": index, "componentType": 5126,
                                 "count": count, "type": kind, **bounds})
        data.extend(packed)
        return index

    times = accessor([(i-1)/40 for i in SAMPLES], len(SAMPLES), "SCALAR", min=[0], max=[1.6])
    for name in ("Surface", "Dive"):
        tracks = rotations(armature, name)
        clip = {"name": name, "samplers": [], "channels": []}
        for n, node in enumerate(nodes):
            if node["name"] not in LIMBS:
                continue
            values = []
            for q in tracks[node["name"]]:
                # Discard the last bits of matrix inversion noise.
                r = Quaternion(tuple(round(x, 6) for x in q)).normalized()
                values.extend([r.x, r.y, r.z, r.w])
            key = accessor(values, len(SAMPLES), "VEC4")
            clip["channels"].append({"sampler": len(clip["samplers"]),
                                     "target": {"node": n, "path": "rotation"}})
            clip["samplers"].append({"input": times, "output": key, "interpolation": "LINEAR"})
        doc["animations"].append(clip)
    doc["buffers"] = [{"byteLength": len(data)}]
    header = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    header += b" " * (-len(header) % 4)
    glb = (struct.pack("<4sIII4s", b"glTF", 2, len(header)+len(data)+28, len(header), b"JSON")
           + header + struct.pack("<I4s", len(data), b"BIN\0") + data)
    with NamedTemporaryFile(dir=out.parent, delete=False) as temp:
        temp.write(glb)
    os.replace(temp.name, out)
    print(f"Wrote {out.name}, {len(glb)} bytes. Two actions, {len(LIMBS)} tracks each.")
