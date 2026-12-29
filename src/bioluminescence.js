import { creekAt } from './jungle-creek.js'
import { sandStart } from './wave-layout.js'
import { markAtlas } from './shore-atlas.js'
import { channelWeight } from './spring-layout.js'
import { surveyIndex } from './shore-pages.js'
import { smooth } from './coast.js'

// Use the actual solar height. The key light becomes the moon at night.
export const planktonVisibility = (solarY) => 1 - smooth(-0.42, -0.09, solarY)

// Individual flashes in airborne spray are short enough to die before
// the main arc peaks. Only a fraction of the drops contain enough cells.
export function sprayLight(drop, age, visible, spring) {
  if (drop.fresh || !visible || age < 0 || age >= 0.142 || drop.vy <= 0) return 0
  const seed = (drop.r * 12437) % 1
  if (seed < 0.53) return 0
  if (drop.z > 16.4 && creekAt(drop.x, drop.z)) return 0
  const ocean = !channelWeight(drop.x, drop.z)
    ? 1
    : 1 - smooth(0.06, 0.7, spring.sample(spring.model.c, drop.x, drop.z))
  return (
    visible * ocean * smooth(0.53, 0.97, seed) * smooth(0, 0.016, age) * (1 - smooth(0.028, 0.142, age))
  )
}

// The shallower sand tile leaves an unused rectangle above its foam in
// the existing basin texture. One response cell covers 2x2 swash cells.
// The tide pool, spring and their filter borders retain their original UVs.
export function flashField(shore) {
  const { sand, w: stride } = shore
  const atlas = shore.atlas.image
  const x0 = sandStart,
    y0 = 4 * sand.h + 4
  const scale = stride / 96
  const w = 27 * scale,
    h = 10.5 * scale
  if (w > 3 * sand.w || y0 + h > atlas.height) throw Error('No space for the surf response')
  const uv = [
    scale / atlas.width,
    scale / atlas.height,
    (x0 + w * 0.5) / atlas.width,
    (y0 + 7.5 * scale) / atlas.height,
  ]
  let last, span, old, next, spent
  const shift = { x: 0, z: 0 }
  function reset() {
    last = undefined
  }
  function advance(time, visible, player) {
    if (!visible) {
      reset()
      return 0
    }
    const now = shore.last
    if (last === now) return Math.min(1, Math.max(0, (time - last) / span))
    if (!old) {
      old = new Float32Array(w * h)
      next = new Float32Array(w * h)
      spent = new Float32Array(w * h)
    }
    const x0world = player && Math.abs(player.x) > 9 ? Math.round(player.x / 4) * 4 : 0
    const z0world = player && (player.z < -6 || player.z > 2) ? Math.round((player.z + 2.25) / 2) * 2 : 0
    const moved = shift.x !== x0world || shift.z !== z0world
    shift.x = x0world
    shift.z = z0world
    const first = moved || last === undefined || now < last || now - last > 0.36
    const dt = first ? 0.05 : now - last
    span = Math.min(0.069, dt)
    last = now
    const decay = Math.exp(-dt / 0.121)
    const recovery = Math.exp(-dt / 1.32)
    const flow = shore.current
    const data = atlas.data
    // Backtrace the luminous population for a fraction of a second.
    // Repeated forcing uses up part of the local flash capacity. Ordinary
    // foam can drift for seconds after the last cells have gone dark.
    const offset = stride / 2 - w + 9 * scale * stride
    for (let j = 0; j < h; j++) {
      let at = 4 * (offset + 2 * j * stride)
      let out = 4 * (x0 + (y0 + j) * atlas.width)
      for (let i = 0; i < w; i++, at += 8, out += 4) {
        const k = j * w + i
        const x = (i + 0.5) / scale - 13.5 + shift.x,
          z = (j + 0.5) / scale - 7.5 + shift.z
        if (shift.x || shift.z) {
          const index = surveyIndex(x, z, stride, shore.pages)
          if (
            index < 0 ||
            index % stride === stride - 1 ||
            (index % shore.pageSize) + stride + 1 >= shore.pageSize
          ) {
            next[k] = spent[k] = data[out] = data[out + 1] = 0
            continue
          }
          at = index * 4
        }
        const east = at + 4,
          north = at + 4 * stride
        const shear = (flow[at + 2] + flow[east + 2] + flow[north + 2] + flow[north + 6]) / 1020
        const hit = (flow[at + 3] + flow[east + 3] + flow[north + 3] + flow[north + 7]) / 1020
        let stimulus = smooth(0.055, 0.87, Math.max(shear, hit * 1.16))
        if (stimulus && channelWeight(x, z) > 0) {
          // Only ocean cells at the river mouth can contribute.
          stimulus *= 1 - smooth(0.08, 0.73, shore.spring.sample(shore.spring.model.c, x, z))
        }
        const fatigue = first ? 0 : spent[k] * recovery
        const release = stimulus * (1 - 0.76 * fatigue)
        spent[k] = fatigue + (1 - fatigue) * stimulus * Math.min(1, dt * 2.35)
        let carried = 0
        if (!first) {
          const x = i - (flow[at] - 128) * ((scale * dt) / 80)
          const y = j - (flow[at + 1] - 128) * ((scale * dt) / 80)
          if (x >= 0 && x < w - 1 && y >= 0 && y < h - 1) {
            const a = x | 0,
              b = y | 0,
              id = a + b * w,
              u = x - a,
              v = y - b
            carried =
              ((1 - u) * old[id] + u * old[id + 1]) * (1 - v) +
              ((1 - u) * old[id + w] + u * old[id + w + 1]) * v
          }
        }
        next[k] = Math.max(release, carried * decay)
        data[out] = Math.round(255 * next[k])
        data[out + 1] = first ? data[out] : Math.round(255 * old[k])
      }
    }
    const tmp = old
    old = next
    next = tmp
    // Away from the cove the pool clocks can sleep. The flash strip still changes.
    markAtlas(shore.atlas, x0, y0, w, h)
    return first ? 1 : 0
  }
  return { advance, reset, uv, shift }
}

export const flashFieldGLSL = `
uniform float plankton,flashBlend;
uniform vec4 flashUV;
uniform vec2 flashShift;
float lingeringLight(vec2 p){
 p-=flashShift;
 vec2 edge=vec2(13.5,5.25)-abs(p+vec2(0.,2.25));
 float inside=smoothstep(.18,1.32,min(edge.x,edge.y));
 if(inside<=0.)return 0.;
 vec2 memory=textureLod(poolMap,p*flashUV.xy+flashUV.zw,0.).rg;
 return inside*mix(memory.g,memory.r,flashBlend);
}
`

export const planktonGLSL =
  flashFieldGLSL +
  `
// Resolve small, randomly timed groups of flashes close to the eye.
// Their phases are fixed in moving water, independent of refresh rate.
float scintillation(vec2 p,float pixel){
 vec2 q=mat2(.821,.571,-.571,.821)*p*15.4;
 vec3 a=fract(floor(q).xyx*vec3(.1031,.1030,.0973));
 a+=dot(a,a.yzx+33.33);
 vec3 id=fract((a.xxy+a.yzz)*a.zyx);
 float age=fract(t*(1.27+.87*id.x)+id.z);
 float light=smoothstep(.0,.028,age)*(1.-smoothstep(.035,.205,age));
 vec2 d=fract(q)-(.21+.58*id.xy);
 float r2=.0056+min(.041,pixel*pixel*82.);
 return light*exp(-dot(d,d)/r2)*(.0056/r2)*(1.-smoothstep(.019,.05,pixel));
}

vec3 radiate(float activity,vec2 p,vec2 velocity,vec2 warp,float pixel,float foam,float lace){
 if(activity<.001)return vec3(0.);
 // A patch of plankton is larger than the bubbles within it. Modulate
 // density independently of foam so the two can separate on the ebb.
 vec2 drift=vec2(.013,-.028)*t;
 vec2 pos=p+warp;
 vec3 patchTex=foamAt(pos*vec2(.12,.17)+drift*.31,2.1).rgb;
 vec2 curl=.093*(patchTex.rb-vec2(.51,.56));
 float shoal=smoothstep(.22,.79,patchTex.r*.62+patchTex.b*.38);
 vec2 local=pos+curl+drift-.051*velocity;
 vec3 whorl=foamAt(mat2(.36,.27,-.39,.52)*local+drift*.53,1.65).rgb;
 float dense=smoothstep(.23,.84,whorl.r*.63+whorl.b*.37);
 float cluster=.089+.73*shoal+.54*dense;
 vec2 fine=local+.049*(whorl.rg-.45);
 vec3 grains=foamAt(fine*vec2(1.32,1.41),clamp(log2(max(.5,pixel*632.)),0.,4.)).rgb;
 float mottling=smoothstep(.14,.85,.42*grains.r+.29*grains.b+.16*lace+.25*dense);
 float glow=activity*cluster;
 float fill=.054+.24*mottling+.082*foam+.18*dense*mottling;
 float sparks=scintillation(pos+drift+curl*.32,pixel);
 vec3 body=mix(vec3(.002,.135,.56),vec3(.003,.71,.99),.16+.57*mottling+.18*foam);
 return glow*(body*fill+sparks*vec3(.24,2.81,4.75));
}
`
