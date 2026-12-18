"""Build art-directed hand rotations in the actual MakeHuman bind pose."""
import json,sys
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation as R
src=Path(sys.argv[1])
from traveler_bind import bind
base, _, _, world, rig, _, joint, _, digits = bind(src)
unit=lambda v:v/np.linalg.norm(v)
def align(a,b):
    a,b=unit(a),unit(b)
    return R.from_quat([*np.cross(a,b),1+a@b])
def end(n):
    return world(base[rig['joints'][rig['bones'][n]['tail']]].mean(axis=0))
# Angles of each phalanx in the plane of flexion, starting at the index.
states={
'open':([[4,12,19],[6,14,22],[8,17,25],[10,21,31]],[[23,17,20],[25,30,13],[8,28,10]]),
'rest':([[27,63,79],[30,68,84],[32,72,88],[39,83,103]],[[15,29,13],[6,36,13],[-9,30,7]]),
'fist':([[72,165,224],[75,168,226],[78,173,235],[82,178,246]],[[13,30,14],[-11,36,10],[-29,6,-3]])}
axis=unit(joint('finger2-1.R')-joint('finger5-1.R'))
y=unit(joint('finger3-2.R')-joint('finger3-1.R'))
z=unit(np.cross(axis,y))
basis=np.array([np.cross(y,z),y,z]).T
out={}
for state,(flex,thumb) in states.items():
    for digit in range(1,6):
        names=[f'finger{digit}-{k}.R' for k in (1,2,3)]
        points=[joint(n) for n in names]+[end(names[-1])]
        parent=R.identity()
        for i,d in enumerate(np.diff(points,axis=0)):
            if digit==1:
                target=align(d,basis@thumb[i])
            else:
                fan=[-3,-1,2,5][digit-2]*(.45 if state=='fist' else 1)
                # Turn the palm-side hinge slightly toward the center of the hand.
                tilt=[8,1,-5,-10][digit-2] if state=='fist' else ([2,0,-1,-3][digit-2] if state=='rest' else 0)
                frame=R.from_matrix(basis)
                target=frame*R.from_euler('ZYX',[-fan,-tilt,flex[digit-2][i]],degrees=True)*frame.inv()*align(d,y)
            q=(parent.inv()*target).as_quat(canonical=True)
            out.setdefault(digits[names[i]][:-1],{})[state]=q.round(7).tolist()
            parent=target
Path('src/hand-poses.json').write_text(json.dumps(out,indent=2)+'\n')
