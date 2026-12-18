import { Quaternion } from 'three'
import { clamp, smooth } from './coast.js'
import takes from './arm-takes.json' with { type: 'json' }

function read(q, data, i, flip) {
  const s = flip ? -1 : 1
  return q.set(data[i], s * data[i+1], s * data[i+2], data[i+3]).normalize()
}

export function armTakes(legs) {
  const a = new Quaternion(), b = new Quaternion()
  const chains = legs.map(l => [l.clavicle,l.arm,l.elbow,l.hand])
  const names = ['Clavicle','Arm','Elbow','Hand']
  function sample(i, clip, frame, weight, mirror) {
    if (weight <= 0) return
    const side = (i === 1) !== mirror ? 'R' : 'L'
    const whole = Math.floor(frame)
    for (let j = 0; j < names.length; j++) {
      const data = clip[names[j]+side]
      const k = whole*4
      read(a,data,k,mirror).slerp(read(b,data,Math.min(k+4,data.length-4),mirror),frame-whole)
      chains[i][j].quaternion.slerp(a,weight)
    }
  }
  return (p, i, gait, free, jump, landWeight) => {
    if (p.kimodo === false || p.climb) return
    const dry = 1-smooth(.04,.6,p.depth)
    sample(i,takes.Walk,(p.gaitDistance/1.5%1)*37,.62*gait*free*(1-p.running)*dry,false)
    if (!(p.launchSpeed > 0 && p.airborne)) return
    // Source right knee leads. Pin takeoff, apex and touchdown to ballistic phase.
    const frame=9+9*clamp(1-p.vy/p.launchSpeed)+12*clamp(-p.vy/p.launchSpeed)
    sample(i,takes.Cove,frame,(.22+.34*smooth(.12,.78,Math.abs(p.vy/p.launchSpeed)))*jump.air*free*landWeight*dry*smooth(.1,.7,p.approach),p.lead<0)
  }
}
