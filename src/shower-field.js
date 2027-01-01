import { DataTexture, LinearFilter, Vector4 } from 'three'
import { frontTime, rainFront } from './rain-cycle.js'
import { smooth } from './coast.js'

// One row per storm, never a texture upload per frame. Time runs along
// the track. Crosswind taper weights both the pulse and retained water.
export const cloudBase = 725
export const leanX = -87, leanZ = 31
const count = 1441
export function showerField() {
  const track = new Vector4(), cell = new Vector4(), tower = new Vector4()
  const data = new Uint8Array(count * 4)
  const curve = new DataTexture(data, count, 1)
  curve.minFilter = curve.magFilter = LinearFilter
  curve.needsUpdate = true
  let previous
  function update(t) {
    const front = rainFront(t)
    track.set(0, 0, 0, 0)
    cell.set(0, 0, 0, 0)
    tower.set(0, 0, 1, 0)
    if (!front) return
    const age = frontTime(t)
    const { dx, dz, speed, width, duration, intensity, preset } = front
    if (age <= (preset ? 187 : 253) || age >= (preset ? 480 : 532)) return
    // A rewind can reconstruct a new object for the same event. Only
    // the duration and intensity change the four curves themselves.
    if (previous?.duration !== duration || previous.intensity !== intensity) {
      for (let i = 0; i < count; i++) {
        const time = 180 + .25 * i
        data[i*4] = Math.round(255 * front.rain(time))
        data[i*4+1] = Math.round(255 * front.leaf(time))
        data[i*4+2] = Math.round(255 * front.ground(time))
        data[i*4+3] = Math.round(255 * front.cloud(time))
      }
      curve.needsUpdate = true
      previous = front
    }
    // The sign of the transverse scale selects the longer offshore
    // lead-in on an explicit study link. Preserve the leaf uniform budget.
    track.set(dx / speed, dz / speed, (preset ? -1 : 1) * speed / width, age)
    const along = (age - 253 - 47 * duration) * speed
    const development = smooth(preset ? 187 : 253, preset ? 208 : 258, age)
    const decay = 1 - smooth(940, 1210, along)
    cell.set(dx * along, dz * along, 33 * duration * speed,
      development * decay * intensity)
    // Light rain still needs a condensed parent. Let the tower grow
    // before its rain reaches the surface and outlast the wet core.
    tower.set(cell.x + leanX, cell.y + leanZ, 1.6 * Math.max(width, cell.z),
      Math.sqrt(development * decay) * (.8 + .2 * intensity))
  }
  return { track, cell, curve, tower, update }
}

export const rainFieldGLSL = `
uniform vec4 rainTrack;
uniform sampler2D rainCurve;
vec4 siteWeather(vec2 p){
 if(rainTrack.w<=0.)return vec4(0.);
 float age=rainTrack.w;
 float across=abs(dot(p,vec2(-rainTrack.y,rainTrack.x))*rainTrack.z);
 float phase=age-dot(p,rainTrack.xy);
 if(across>=1. || phase<=180. || phase>=540.)return vec4(0.);
 float life=rainTrack.z<0.?smoothstep(187.,213.,age)*(1.-smoothstep(450.,480.,age))
                            :smoothstep(253.,258.,age)*(1.-smoothstep(491.,532.,age));
 float u=((phase-180.)*4.+.5)/${count}.;
 return textureLod(rainCurve,vec2(u,.5),0.)*(life*(1.-smoothstep(.26,1.,across)));
}
`

// Direct light also crosses the falling water when a low sun can
// shine below the parent cloud. Keep the clear sectors at full strength.
export const rainBeam = rate => 1 - smooth(.06, .88, rate)
export const rainBeamGLSL = `
float rainBeam(float rate){return 1.-smoothstep(.06,.88,rate);}
`
