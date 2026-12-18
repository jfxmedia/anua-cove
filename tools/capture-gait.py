import re,numpy as np,json
from scipy.spatial.transform import Rotation
from scipy.signal import find_peaks
from pathlib import Path
import sys
def read(name):
 h,f=(Path(sys.argv[1]) / (name+'.bvh')).read_text().split('MOTION')
 data=np.loadtxt(f.strip().splitlines()[2:])
 order=[]; parents={}; offsets={}; stack=[]
 for l in h.splitlines():
  a=l.split()
  if not a: continue
  if a[0] in ['ROOT','JOINT','End']: key=a[1]
  if a[0]=='{':
   if key!='Site':
    order.append(key)
    if stack: parents[key]=stack[-1]
   stack.append(key)
  if a[0]=='}': stack.pop()
  if a[0]=='OFFSET':offsets[stack[-1]]=np.array(a[1:],float)
 pos={'Hips':data[:,:3]}; rot={}
 for i,k in enumerate(order):
  q=Rotation.from_euler('ZYX',data[:,3*i+3:3*i+6],degrees=True)
  if i:
   b=parents[k]
   pos[k]=pos[b]+rot[b].apply(offsets[k])
   q=rot[b]*q
  rot[k]=q
 fw=pos['Hips'][-1]-pos['Hips'][0]; fw[1]=0; fw/=np.linalg.norm(fw)
 up=np.array([0,1,0])
 vec=lambda a,b: pos[a]-pos[b]
 phase=vec('RightFoot','LeftFoot')@fw
 peaks=find_peaks(phase,distance=55)[0]
 print(name,fw,peaks,phase[peaks])
 for s in ['Right','Left']:
  arm=vec(s+'ForeArm',s+'Arm'); lower=vec(s+'Hand',s+'ForeArm')
  pitch=np.arctan2(arm@fw,-arm@up)
  flex=np.arccos(np.clip(np.sum(arm*lower,axis=1)/np.linalg.norm(arm,axis=1)/np.linalg.norm(lower,axis=1),-1,1))
  print(s,np.round([pitch.min(),pitch.max(),flex.min(),flex.max()],2),np.round(pitch[peaks],2))
 peaks=peaks[phase[peaks]>0]
 a,b=peaks[:2]
 # Smooth with a periodic 4-harmonic fit to avoid a value or velocity seam.
 def design(x):
  t=2*np.pi*x[:,None]*np.arange(1,5)
  return np.column_stack([np.ones(len(t)),np.sin(t),np.cos(t)])
 source=design(np.arange(b-a)/(b-a)); target=design(np.arange(48)/48)
 def loop(y):
  return target@np.linalg.lstsq(source,y[a:b],rcond=None)[0]
 def angle(k):
  line=vec('Right'+k,'Left'+k)
  return np.arcsin(line@fw/np.linalg.norm(line,axis=1))
 curves={}
 for name2,k in [('pelvis','UpLeg'),('torso','Arm')]:
  y=loop(angle(k)); curves[name2]=y-y.mean()
 for s in ['Right','Left']:
  arm=vec(s+'ForeArm',s+'Arm'); lower=vec(s+'Hand',s+'ForeArm')
  curves[s[0]+'swing']=loop(np.arctan2(arm@fw,-arm@up))
  curves[s[0]+'bend']=loop(np.arccos(np.clip(np.sum(arm*lower,axis=1)/np.linalg.norm(arm,axis=1)/np.linalg.norm(lower,axis=1),-1,1)))
  y=loop(pos[s+'Foot'][:,1]); curves[s[0]+'heel']=(y-y.min())/np.ptp(y)
 for k,y in curves.items():print(k,y[::8].round(2))
 return {k:v.round(5).tolist() for k,v in curves.items()}
Path('src/capture.json').write_text(json.dumps([read('35_01'),read('09_01')]))
