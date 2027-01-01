import { smooth } from './coast.js'
import { climateGLSL } from './crown-cover.js'

const fract = x => x - Math.floor(x)
const f = Math.fround

// A representative drop strikes a blade, which bends down and rings back
// around its loaded position. Use the same event at a live drip tip and at
// its rendered vertices. The clock never changes speed with rain intensity.
export function tipRain(id, t, shelter, rain, out) {
  const key = id % 4096
  const seed = fract(key * (1613 / 4096))
  const clock = f(f(f(t) * (3 + .75 * seed)) + seed)
  const drop = fract(((Math.floor(clock) + key) % 4096) * (1867 / 4096))
  const rank = fract(f(drop * (drop + 53)))
  const load = rain.y * (1 - .58 * shelter)
  const flow = rain.x * (1 - .84 * shelter) + .14 * shelter * rain.y
  const force = (.16 + .84 * smooth(0, .55, flow)) * (.37 + .63 * fract(7 * drop))
  const strike = smooth(rank, rank + .06, flow) * force
  const age = fract(clock) - (.18 + .14 * fract(13 * drop))
  const u = Math.min(1, Math.max(0, age * 1.5))
  const impulse = strike * (1 - u) ** 2 * Math.sin(12.56637 * u)
  out.age = age / (3 + .75 * seed)
  out.strike = strike
  out.flow = flow
  out.load = load
  out.bend = .017 * load + .026 * impulse
}

export const leafRainGLSL = `
#ifdef FOLIAGE
uniform vec4 rainState;
#ifdef SUN_PASS
${climateGLSL}
#else
varying vec2 caughtRain;
#endif
// The closure field is fixed at planting. Sample before wind or contact,
// so the lit leaf, moving shadow and reconstructed motion agree.
vec2 interceptedRain(vec3 restPoint){
 vec2 crown=forestClimate(restPoint.xz).rg;
 float cover=crown.x*smoothstep(0.,1.5,crown.y-restPoint.y);
 return vec2(rainState.x*(1.-.84*cover)+.14*cover*rainState.y,
             rainState.y*(1.-.58*cover));
}
float rainImpulse(float key,float phase,float time,float flow){
 if(flow<=0.)return 0.;
 float seed=fract(key*(1613./4096.));
 float clock=time*(3.+.75*seed)+seed+phase;
 float drop=fract(mod(floor(clock)+key,4096.)*(1867./4096.));
 float rank=fract(drop*(drop+53.));
 float age=fract(clock)-(.18+.14*fract(13.*drop));
 if(flow<=rank || age<=0. || age>=.666667)return 0.;
 float u=age*1.5;
 float force=(.16+.84*smoothstep(0.,.55,flow))*(.37+.63*fract(7.*drop));
 float strike=smoothstep(rank,rank+.06,flow)*force;
 return strike*(1.-u)*(1.-u)*sin(12.56637*u);
}
#endif
`
