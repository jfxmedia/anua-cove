"""Shared MakeHuman shape and joint layout for the mesh and pose generators."""
import json
import numpy as np

def obj(text, body=False):
    v, uv, quads = [], [], []
    group = ''
    for line in text.splitlines():
        parts = line.split()
        if not parts: continue
        if parts[0] == 'v': v.append(list(map(float, parts[1:4])))
        if parts[0] == 'g': group = parts[1]
        if parts[0] == 'vt': uv.append(list(map(float, parts[1:3])))
        if parts[0] == 'f' and (not body or group == 'body'):
            quads.append([tuple(int(k)-1 for k in item.split('/')[:2]) for item in parts[1:]])
    return np.array(v), np.array(uv), quads


def bind(src):
    base, base_uv, faces = obj((src / 'base.obj').read_text(), True)
    for target, strength in [('african', .28), ('asian', .26), ('caucasian', .46)]:
        delta = np.loadtxt(src / (target + '-male-young.target'))
        base[delta[:, 0].astype(int)] += delta[:, 1:] * strength

    # MakeHuman is in decimetres facing +Z. Keep a right-handed coordinate frame.
    ground = min(base[:13380, 1])
    def world(v):
        return (v - [0, ground, 0.14]) * [-.102, .102, -.102]


    rig = json.loads((src / 'default.mhskel').read_text())
    source_weights = json.loads((src / 'default_weights.mhw').read_text())['weights']


    def joint(name):
        return world(base[rig['joints'][rig['bones'][name]['head']]].mean(axis=0))


    bones = {}
    bones['Hips'] = (None, .5 * (joint('upperleg01.L') + joint('upperleg01.R')))
    bones['Spine'] = ('Hips', joint('spine04'))
    bones['Chest'] = ('Spine', joint('spine02'))
    bones['Neck'] = ('Chest', joint('neck01'))
    bones['Head'] = ('Neck', joint('neck03'))
    bones['Locks'] = ('Head', np.array([0., 1.692, -.028]))
    for side in ['L', 'R']:
        for name, parent, bone in [
            ('Clavicle', 'Chest', 'clavicle'), ('Arm', 'Clavicle'+side, 'upperarm01'),
            ('Elbow', 'Arm'+side, 'lowerarm01'), ('Hand', 'Elbow'+side, 'wrist'),
            ('Fingers', 'Hand'+side, 'finger3-1'), ('Tips', 'Fingers'+side, 'finger3-2'),
            ('Thigh', 'Hips', 'upperleg01'), ('Knee', 'Thigh'+side, 'lowerleg01'),
            ('Foot', 'Knee'+side, 'foot'), ('Toe', 'Foot'+side, 'toe1-1')]:
            bones[name+side] = (parent, joint(bone+'.'+side))


    # Preserve the middle knuckle and middle hinge names used by contact and stroke clips.
    digits = {}
    for side in 'LR':
        for i, digit in enumerate(('Thumb','Index','Middle','Ring','Little'), 1):
            parent = 'Hand'+side
            for segment in range(1,4):
                source = f'finger{i}-{segment}.{side}'
                name = { (3,1):'Fingers', (3,2):'Tips' }.get((i,segment),digit+str(segment))+side
                bones[name] = (parent,joint(source))
                digits[source] = parent = name

    return base, base_uv, faces, world, rig, source_weights, joint, bones, digits
