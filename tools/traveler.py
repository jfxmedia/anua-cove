"""Offline character fitting and skeletal GLB export. See docs/TRAVELER.md.
Requires numpy, Node and sharp. Use only the CC0 MakeHuman packs listed below.
"""
import hashlib
import io
import json
import math
import re
import struct
import subprocess
import sys
import urllib.request
from pathlib import Path
from zipfile import ZipFile

import numpy as np

src = Path(sys.argv[1] if len(sys.argv) > 1 else 'originals/traveler')
src.mkdir(exist_ok=True, parents=True)
out = Path('public/assets')
source_urls = json.loads(Path('tools/traveler-sources.json').read_text())
for name, source in source_urls.items():
    file = src / name
    if not file.exists():
        print('Downloading', name, flush=True)
        with urllib.request.urlopen(source['url'], timeout=150) as response:
            data = response.read()
        assert hashlib.sha256(data).hexdigest() == source['sha256']
        file.write_bytes(data)
    assert hashlib.sha256(file.read_bytes()).hexdigest() == source['sha256'], name

system, shirts, pants = (ZipFile(src / (i + '.zip')) for i in ['makehuman_system_assets', 'shirts01', 'pants01'])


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
bones['Chest'] = ('Hips', joint('spine04'))
bones['Head'] = ('Chest', joint('neck01'))
for side in ['L', 'R']:
    for name, parent, bone in [
        ('Arm', 'Chest', 'upperarm01'), ('Elbow', 'Arm'+side, 'lowerarm01'),
        ('Hand', 'Elbow'+side, 'wrist'), ('Thigh', 'Hips', 'upperleg01'),
        ('Knee', 'Thigh'+side, 'lowerleg01'), ('Foot', 'Knee'+side, 'foot')]:
        bones[name+side] = (parent, joint(bone+'.'+side))


def reduce_bone(b):
    if b.startswith(('upperarm','lowerarm','upperleg','lowerleg','foot','toe','wrist','finger','metacarpal')):
        keys = {'upperarm':'Arm','lowerarm':'Elbow','upperleg':'Thigh','lowerleg':'Knee','foot':'Foot','toe':'Foot','wrist':'Hand','finger':'Hand','metacarpal':'Hand'}
        return next(v for k, v in keys.items() if b.startswith(k)) + b[-1]
    if b.startswith(('shoulder','clavicle','breast')) or b in ('spine01','spine02','spine03','spine04'): return 'Chest'
    if b.startswith(('pelvis','root','spine05')): return 'Hips'
    return 'Head'


weights = np.zeros((len(base), len(bones)))
for name, vertices in source_weights.items():
    index = list(bones).index(reduce_bone(name))
    for ix, strength in vertices: weights[ix, index] += strength

def fitted(archive, folder):
    cloth = next(s for s in archive.namelist() if s.startswith(folder + '/') and s.endswith('.mhclo'))
    text = archive.read(cloth).decode('utf8')
    object_name = re.search(r'obj_file\s+(\S+)', text)[1]
    original, uv, quads = obj(archive.read(folder + '/' + object_name).decode('utf8'))
    scale = np.ones(3)
    for i, axis in enumerate('xyz'):
        a, b, d = re.search(axis+r'_scale\s+(\d+)\s+(\d+)\s+([\d.]+)', text).groups()
        scale[i] = abs(base[int(a), i] - base[int(b), i]) / float(d)
    p, w = [], []
    for line in text.split('verts 0')[1].split('delete_verts')[0].strip().splitlines():
        if not line.strip() or line.startswith('#'): continue
        a = list(map(float, line.split()))
        if len(a)==1:
            p.append(base[int(a[0])]); w.append(weights[int(a[0])]); continue
        indices = np.array(a[:3], dtype=int)
        coeff = np.array(a[3:6])
        p.append(coeff @ base[indices] + scale * np.array(a[6:9]))
        w.append(np.maximum(0,coeff @ weights[indices]))
    assert len(p)==len(original)
    return world(np.array(p)), uv, quads, np.array(w)


shirt = fitted(shirts,'clothes/namuhekam_male_polo_shirt')
shorts = fitted(pants,'clothes/cortu_cargo_pants')
hair = fitted(system,'hair/short02')
eyes = fitted(system,'eyes/low-poly')
brows = fitted(system,'eyebrows/eyebrow001')

# Remove hidden geometry. Keep overlap at the neckline, sleeve and shorts.
body = world(base)
def exposed(face):
    x,y,z=body[[v for v,t in face]].mean(axis=0)
    return y < .715 or (y>1.43 and abs(x)<.107) or (abs(x)>.246 and y<1.365) or y>1.53
skin = body, base_uv, [face for face in faces if exposed(face)], weights

# Let the bottom of the shirt drape from the hips. Cut the trousers at
# an existing edge loop above the knee and flare the legs very slightly.
p, uv, polys, w = shorts
polys = [face for face in polys if min(p[i,1] for i,t in face) > .56]
for i,(x,y,z) in enumerate(p):
    # Taper the covered waistband under the hem. Lock it to the same
    # bone as the shirt so it cannot cut through in a long stride.
    if y > .81:
        coverage = min(1, (y - .81) / .132)
        p[i,0] *= 1 - .14 * coverage
        p[i,2] *= 1 - .28 * coverage
        w[i,:] *= 1 - coverage
        w[i,0] += coverage
    if y < .76:
        p[i,0] += (x-np.sign(x)*.136)*.09
        p[i,2] = (z+.018)*1.11-.018
        w[i,:] = 0
        w[i,list(bones).index('Thigh'+('L' if x<0 else 'R'))] = 1
shorts=p,uv,polys,w
for i,(x,y,z) in enumerate(shirt[0]):
    if y < 1.06:
        shirt[0][i,:] += np.array([x*.055,0,z*.080]) * min(1,(1.06-y)/.118)
        shirt[3][i,:] = 0
        shirt[3][i,0]=1

# An original woven sun hat with a rolled brim, crown crease and ribbon.
def hat():
    rings=[(.086,.101,1.704,0),(.153,.177,1.690,.253),(.165,.188,1.686,.291),
           (.166,.189,1.689,.317),(.165,.188,1.693,.334),(.156,.179,1.695,.365),
           (.098,.116,1.713,.52),(.096,.115,1.717,.54),(.096,.115,1.742,.65),
           (.094,.113,1.744,.662),(.090,.111,1.78,.781),(.079,.096,1.806,.843),
           (.065,.080,1.807,.89),(.048,.064,1.792,.93),(.001,.001,1.795,1)]
    n=72
    pos,tex,quad=[],[],[]
    for j,(rx,rz,y,v) in enumerate(rings):
        for i in range(n+1):
            u=i/n;a=u*math.tau;h=y
            h+=(.009*math.cos(2*a)+.004*math.sin(3*a)+.006*math.cos(a))*max(0,(rx-.092)/.074)
            if j>=10: h+=.005*math.sin(2*a)
            pos.append([rx*math.sin(a),h,rz*math.cos(a)-.041])
            tex.append([u,v])
            k=len(pos)-1
            if i*j: quad.append([(m,m) for m in (k-n-2,k-n-1,k,k-1)])
    weights=np.zeros((len(pos),len(bones)))
    weights[:,2]=1
    return np.array(pos),np.array(tex),quad,weights

# Write a portable glTF skeleton, per-part UVs and four influences per vertex.
buffer=bytearray()
nodes=[]
doc={'asset':{'version':'2.0','generator':'Anua traveler','copyright':'CC0 MakeHuman contributors. See credits.txt'},
     'scene':0,'scenes':[{'nodes':[0]}],'nodes':nodes,'meshes':[],'bufferViews':[],'accessors':[]}


def attr(data, dtype, typ):
    raw=np.asarray(data,dtype=dtype)
    buf=raw.tobytes()
    obj={'type':typ,'bufferView':len(doc['bufferViews']),'componentType':{'<f4':5126,'<u2':5123,'u1':5121}[dtype],'count':len(raw)}
    if typ=='VEC3':
        obj.update(min=raw.min(0).tolist(),max=raw.max(0).tolist())
    doc['bufferViews'].append({'buffer':0,'byteOffset':len(buffer),'byteLength':len(buf)})
    buffer.extend(buf)
    buffer.extend(bytes(-len(buffer)%4))
    doc['accessors'].append(obj)
    return len(doc['accessors'])-1

bind=[]
for i,(name,(parent,position)) in enumerate(bones.items()):
    local=position.copy()
    if parent:
        local -= bones[parent][1]
        nodes[list(bones).index(parent)].setdefault('children',[]).append(i)
    nodes.append({'name':name,'translation':local.tolist()})
    matrix=np.eye(4)
    matrix[3,:3]=-position
    bind.append(matrix)
doc['skins']=[{'skeleton':0,'joints':list(range(len(bones))),'inverseBindMatrices':attr(bind,'<f4','MAT4')}]


def piece(name, data):
    p,uv,poly,w=data
    n=np.zeros_like(p)
    index,verts,faces={},[],[]
    for face in poly:
        for k in range(1,len(face)-1):
            tri=[face[0],face[k],face[k+1]]
            ids=[i for i,t in tri]
            a,b,c=p[ids]
            normal=np.cross(b-a,c-a)
            n[ids]+=normal/max(1e-9,np.linalg.norm(normal))
            for key in tri:
                if key not in index:
                    index[key]=len(verts)
                    verts.append(key)
                faces.append(index[key])
    pos,tex = np.array(verts).T
    n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-8)
    joints=np.argsort(-w[pos],axis=1)[:,:4]
    amp=np.take_along_axis(w[pos], joints,axis=1)
    assert amp.sum(axis=1).min()>0, name
    amp/=amp.sum(axis=1,keepdims=True)
    attrs={'POSITION':attr(p[pos],'<f4','VEC3'), 'NORMAL':attr(n[pos],'<f4','VEC3'),
           'TEXCOORD_0':attr(uv[tex]*[1,-1]+[0,1],'<f4','VEC2'),
           'WEIGHTS_0':attr(amp,'<f4','VEC4'),'JOINTS_0':attr(joints,'u1','VEC4')}
    doc['scenes'][0]['nodes'].append(len(nodes))
    nodes.append({'name':name,'mesh':len(doc['meshes']),'skin':0})
    doc['meshes'].append({'name':name,'primitives':[{'attributes':attrs,'indices':attr(faces,'<u2','SCALAR')}]})
    print(name,len(pos),len(faces)//3)

for name, data in [('skin',skin),('shirt',shirt),('shorts',shorts),('eyes',eyes),('brows',brows),('hair',hair),('brim',hat())]:
    piece(name,data)

doc['buffers']=[{'byteLength':len(buffer)}]
header=json.dumps(doc,separators=(',',':')).encode()
header+=b' '*(-len(header)%4)
(out / 'traveler.glb').write_bytes(struct.pack('<4sIII4s',b'glTF',2,len(buffer)+len(header)+28,len(header),b'JSON')+header+struct.pack('<I4s',len(buffer),b'BIN\0')+buffer)

# Compress the CC0 source maps with the same sharp pipeline as the landscape.
for name, archive, path, width in [
    ('skin',system,'skins/young_asian_male/young_lightskinned_male_diffuse3.png',1024),
    ('shirt',shirts,'clothes/namuhekam_male_polo_shirt/Polo_Base_Color.png',768),
    ('shirt-n',shirts,'clothes/namuhekam_male_polo_shirt/Polo_Normal_OpenGL.png',768),
    ('shorts',pants,'clothes/cortu_cargo_pants/cargo_pants_diff.png',512),
    ('shorts-n',pants,'clothes/cortu_cargo_pants/cargo_pants_norm.png',512),
    ('hair',system,'hair/short02/short02_diffuse.png',512),
    ('eyes',system,'eyes/materials/brown_eye.png',128),
    ('brows',system,'eyebrows/eyebrow001/eyebrow001.png',128)]:
    subprocess.run(['node','-e',f"require('sharp')(require('fs').readFileSync(0)).resize({width}).webp({{quality:87}}).toFile('public/assets/{name}.webp')"],input=archive.read(path),check=True)
