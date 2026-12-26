import * as T from 'three'
import { terrain } from '../src/geometry.js'
import { sceneryVisibility } from '../src/visibility.js'
import { land } from '../src/coast.js'
import { trailStart } from '../src/mountain.js'
// Deterministic CPU selector over the real seeded survey. Counts only
// selected terrain indices, not whole-frame triangles, GPU time or FPS.
// Run separately with 0 / 1 to avoid sharing setup state or memory.
if (!['0','1'].includes(process.argv[2])) throw new Error('Use 0 (legacy) or 1 (blocks)')
const enabled=process.argv[2]==='1'
const world=new T.Scene()
const env={compact:false,material:(id,flags)=> new T.ShaderMaterial({name:id, defines:Object.fromEntries(flags.map(f=>[f,1]))}),
  add:(g,m,cast,reflect)=>{const mesh=new T.Mesh(g,m);if(cast)mesh.layers.enable(1);if(reflect)mesh.layers.enable(2);if(m.defines.GROUND)world.add(mesh);return mesh}}
terrain(env)
const v=sceneryVisibility(world,new T.Vector3(0,1,0),true,null,enabled)
const bytes=world.children.reduce((s,m)=>s+m.geometry.index.array.byteLength,0)
console.log('Blocks:',enabled,'resident source index MiB:',(bytes/1048576).toFixed(2))
const eye=new T.PerspectiveCamera(65,809/1465,.05,3000), mirror=eye.clone()
const poses=[['cove',-5.83,2.27,-.888,-.292], ['shallows',-1.06,-5.03,0,-.48],['sea to island',-1.06,-5.6,Math.PI+.24,.13],['jungle',-.45,19.35,3.12,.03],['ascent',...trailStart(12)],['selva',...trailStart(895)],['summit',...trailStart(-1)],['rock runoff',5.82,1.75,1.25,-.23]]
for(const [name,x,z,yaw,pitch] of poses){
 eye.position.set(x,Math.max(land(x,z)+1.6,0.1),z)
 eye.rotation.order='YXZ';eye.rotation.set(pitch,yaw,0);eye.updateMatrixWorld()
 mirror.position.copy(eye.position);mirror.position.y*=-1
 mirror.rotation.order='YXZ';mirror.rotation.set(-pitch,yaw,0);mirror.updateMatrixWorld()
 v.cameras(eye,mirror,true,null,eye.position,true)
 const metrics=[]
 for(const [cam,layer] of [[eye,0],[mirror,2]]){
   v.prepare(cam,layer)
   metrics.push(world.children.reduce((n,m)=>n+(m.visible&&m.layers.isEnabled(layer)?Math.min(m.geometry.index.count, m.geometry.drawRange.count)/3:0),0))
 }
 console.log(name,metrics.join(','))
}
