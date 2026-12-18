import { Quaternion } from 'three'
import poses from './hand-poses.json' with {type:'json'}
import { clamp, smooth } from './coast.js'

// Mirror bind-space rotations across X once. Pose all five chains without
// creating objects per frame. Thumb opposition finishes after the fingers.
export function articulate(joints, side) {
  const sign = side === 'R' ? 1 : -1
  const mirror = ([x,y,z,w]) => new Quaternion(x, sign*y, sign*z, w).normalize()
  const tracks = Object.entries(poses).map(([name,pose]) => ({
    lead: name.startsWith("Little") ? .22 : name.startsWith("Ring") ? .13 : name.startsWith("Index") ? -.11 : 0,
    bone:joints[name+side], thumb:name.startsWith('Thumb'),
    open:mirror(pose.open), rest:mirror(pose.rest), fist:mirror(pose.fist),
  }))
  const target = new Quaternion()
  return (curl, weight=1) => {
    const grip = clamp((curl-.44)/.56)
    for (const t of tracks) {
      if(curl<.44) target.slerpQuaternions(t.open,t.rest,clamp(curl/.44))
      else target.slerpQuaternions(t.rest,t.fist,t.thumb?smooth(.1,1,grip):grip+t.lead*grip*(1-grip))
      t.bone.quaternion.slerp(target,weight)
    }
  }
}
