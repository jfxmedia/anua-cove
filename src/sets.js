import { smooth } from './coast.js'

// Stratified arrivals keep the shortest two events from merging. All receivers
// evaluate this in retarded wave time, after travel around the headlands.
const period = 57
const norm = 251
function randomSet(i) {
  const j = i - norm * Math.floor(i / norm)
  return ((37 * j * j + 73 * j + 31) % norm) / norm
}
export function arrival(i) {
  return period * i + 13 + 31 * randomSet(i)
}

// Each press launches immediately. Preserve earlier crests and backwash
// as the new wave enters the same travel-time chart.
const duration = 12
const lead = 0.85
const height = 0.56
export const waveSlots = 8
const launches = []
const frame = {
  count: 0,
  blend: 0,
  origin: new Float64Array(waveSlots),
  amplitude: new Float64Array(waveSlots),
}
let stamp = NaN
export function sendWave(t) {
  stamp = NaN
  while (launches.length && launches[0] <= t - duration) launches.shift()
  // Keep shader and physics work bounded under sustained input. Merge
  // the closest earlier pair, preserving the rest of the advancing train.
  if (launches.length === waveSlots) {
    let k = 0
    for (let i = 1; i < launches.length - 1; i++) {
      if (launches[i + 1] - launches[i] < launches[k + 1] - launches[k]) k = i
    }
    launches.splice(k, 2, (launches[k] + launches[k + 1]) / 2)
  }
  launches.push(t)
  return true
}
export function clearWave() {
  launches.length = 0
  stamp = NaN
}

// Build once per simulation time for JS, Wasm and the surface shader.
// Nearby launches share a height budget. Fade that sharing in with the
// new front so a second press never cuts down an existing wave instantly.
const fades = new Float64Array(waveSlots)
export function manualWaves(t) {
  if (stamp === t) return frame
  stamp = t
  frame.blend = frame.count = 0
  for (const start of launches) {
    const age = t - start
    if (age <= 0 || age >= duration) continue
    const i = frame.count++
    frame.origin[i] = start + lead
    fades[i] = smooth(0, lead, age) * (1 - smooth(9, duration, age))
    frame.blend = Math.max(frame.blend, fades[i])
  }
  for (let i = 0; i < frame.count; i++) {
    let load = fades[i]
    for (let j = 0; j < frame.count; j++) {
      if (i !== j) load += fades[j] * (1 - smooth(0, 1.5, Math.abs(frame.origin[i] - frame.origin[j])))
    }
    frame.amplitude[i] = (height * fades[i]) / Math.max(1, load / 1.25)
  }
  return frame
}

function pulse(age, shoal, along, info, lag, span, amplitude, big = false) {
  if (Math.abs(age) > 5.1 || !amplitude) return 0
  // The tall lip pitches at the shelf. Lose head and spread the water
  // into a longer bore behind it as the depth falls away.
  const broken = big ? smooth(0.78, 0.99, shoal) : 0
  const front = (3.25 - 0.75 * shoal) * span
  const tail = (4.36 + 0.72 * broken) * span
  // Water drawn down ahead of a set feeds a longer shoulder behind
  // the crest. Keep the draw inside the 5.1 s support of the pulse.
  const q = big ? 0.3 + 0.1 * broken : 0.44 - 0.09 * shoal
  const shoulder = (big ? 0.25 : 0.2) * (5.1 - front)
  const width = age < 0 ? front + shoulder / q : tail
  const u = age / width
  // The top outruns the base in shallow water. Transfer time from
  // the rising face to the back, preserving both ends and pulse area.
  // Relax the skew as the falling lip loses its momentum on the flat.
  const pitch = smooth(0.44, 0.81, shoal) * (1 - smooth(0.87, 1, shoal))
  const lead = q * front * (big ? 0.41 : 0.32) * pitch
  // The slower, turbulent bore leaves a longer body of water on the
  // shelf. Spread the same positive area over that longer passage.
  const widthIn = q * front - lead
  const widthOut = q * tail + lead + shoulder
  const spread = 0.52 * broken * widthOut
  const peak = 1 - spread / (widthIn + widthOut + spread)
  const side = age < -lead ? widthIn : widthOut + spread
  const v = (age + lead) / side
  const a = Math.max(0, 1 - v * v),
    b = Math.max(0, 1 - u * u)
  const scale =
    (amplitude * (1 - 0.42 * broken) * (0.88 + 0.16 * shoal) * (0.98 + 0.109 * along)) / (1 - q)
  // Equal integrated area above and below still water, with a steeper front.
  if (info) {
    // A large arrival replaces the ordinary breaker in the same part of
    // the train. Use the set's local travel time and asymmetric shoulders
    // so this handoff travels with the crest, even around a headland.
    // Carry the derivative, otherwise the hidden lip can still shed spray.
    const extent = age < 0 ? front : tail
    const phase = Math.abs(age) / extent
    if (phase < 0.86) {
      const p = Math.max(0, (phase - 0.52) / 0.34)
      const load = smooth(0, 0.2, amplitude)
      const keep = 1 - load * (1 - p * p * (3 - 2 * p))
      const rate = (load * 6 * p * (1 - p) * Math.sign(age)) / (0.34 * extent)
      info.trainRate = info.trainRate * keep + info.trainWeight * rate
      info.trainWeight *= keep
    }
    info.rate += scale * 6 * ((q * u * b * b) / width - (peak * v * a * a) / side)
    // Remember the incident size through the break. The falling set
    // must not pitch again as a small roller in the next shallows.
    info.setHeight = Math.max(info.setHeight, amplitude * smooth(0, 0.45, a))
  }
  const surge = scale * (peak * a * a * a - q * b * b * b)
  // Estimate how far down the trailing face the supplying water has
  // fallen, in units of the positive pulse width. Leave the trough alone.
  if (info && lag > 0 && surge > 0.012) {
    const back = (age + lag) / (tail * q)
    info.spent = Math.max(info.spent, smooth(0.08, 0.68, back) * smooth(0.012, 0.09, surge))
  }
  return surge
}
export function longWave(tau, shoal, along, info, lag = 0, waves = null) {
  const blend = waves?.blend ?? 0
  if (info) {
    info.spent = info.setHeight = info.trainRate = 0
    info.trainWeight = 1
  }
  const i = Math.floor(tau / period)
  const age = tau - arrival(i)
  // Replace a coincident set instead of stacking two extremes.
  const natural =
    blend === 1 || Math.abs(age) > 5.1
      ? 0
      : pulse(
          age,
          shoal,
          along,
          info,
          lag,
          0.85 + 0.3 * randomSet(i + 17),
          (0.217 + 0.074 * randomSet(i + 33)) * (1 - blend),
        )
  if (!blend) return natural
  let total = natural
  for (let j = 0; j < waves.count; j++) {
    total += pulse(tau - waves.origin[j], shoal, along, info, lag, 1, waves.amplitude[j], true)
  }
  return total
}
export const setsGLSL = `
uniform vec2 bigWaves[${waveSlots}];
uniform float bigBlend;
float randomSet(float i){
  float j=mod(i,251.);
  return mod(37.*j*j+73.*j+31.,251.)/251.;
}
vec3 setPulse(float age,float shoal,float along,float lag,float span,float amplitude,bool big,inout vec2 train){
 if(abs(age)>5.1||amplitude==0.)return vec3(0.);
 float broken=big?smoothstep(.78,.99,shoal):0.;
 float front=(3.25-.75*shoal)*span;
 float tail=(4.36+.72*broken)*span;
 float extent=age<0.?front:tail;
 float phase=abs(age)/extent;
 if(phase<.86){
   float p=max(0.,(phase-.52)/.34);
   float load=smoothstep(0.,.2,amplitude);
   float keep=1.-load*(1.-p*p*(3.-2.*p));
   float rate=load*6.*p*(1.-p)*sign(age)/(.34*extent);
   train=vec2(train.x*keep,train.y*keep+train.x*rate);
 }
 float q=big?.3+.1*broken:.44-.09*shoal;
 float shoulder=(big?.25:.2)*(5.1-front);
 float width=age<0.?front+shoulder/q:tail;
 float u=age/width;
 float pitch=smoothstep(.44,.81,shoal)*(1.-smoothstep(.87,1.,shoal));
 float lead=q*front*(big?.41:.32)*pitch;
 float widthIn=q*front-lead,widthOut=q*tail+lead+shoulder;
 float spread=.52*broken*widthOut;
 float peak=1.-spread/(widthIn+widthOut+spread);
 float side=age< -lead?widthIn:widthOut+spread;
 float v=(age+lead)/side;
 float a=max(0.,1.-v*v),b=max(0.,1.-u*u);
 float scale=amplitude*(1.-.42*broken)*(.88+.16*shoal)*(.98+.109*along)/(1.-q);
 float surge=scale*(peak*a*a*a-q*b*b*b);
 float back=(age+lag)/(tail*q);
 float loss=lag>0.?smoothstep(.08,.68,back)*smoothstep(.012,.09,surge):0.;
 return vec3(surge,scale*6.*(q*u*b*b/width-peak*v*a*a/side),loss);
}
vec3 longWave(float tau,float shoal,float along,float lag,inout vec2 train){
 float i=floor(tau/57.);
 float age=tau-(57.*i+13.+31.*randomSet(i));
 vec3 surge=vec3(0.);
 if(bigBlend<1. && abs(age)<=5.1){
   surge=setPulse(age,shoal,along,lag,.85+.3*randomSet(i+17.),(.217+.074*randomSet(i+33.))*(1.-bigBlend),false,train);
 }
 for(int j=0;j<${waveSlots};++j){
   vec2 wave=bigWaves[j];
   if(wave.y==0.)break;
   vec3 extra=setPulse(tau-wave.x,shoal,along,lag,1.,wave.y,true,train);
   surge=vec3(surge.xy+extra.xy,max(surge.z,extra.z));
 }
 return surge;
}
`

// Delays stored in the wave atlas are shorter than one set period.
// Evaluate the neighboring sets too so crossing a boundary is continuous.
export function writeSetClock(t, frame, offset) {
  const i = Math.floor(t / period)
  const { count, blend, origin, amplitude } = manualWaves(t)
  frame[offset++] = count
  for (let j = i - 1; j <= i + 1; j++) {
    frame[offset++] = arrival(j)
    frame[offset++] = 0.85 + 0.3 * randomSet(j + 17)
    frame[offset++] = (0.217 + 0.074 * randomSet(j + 33)) * (1 - blend)
  }
  for (let j = 0; j < count; j++) {
    frame[offset++] = origin[j]
    frame[offset++] = 1
    frame[offset++] = amplitude[j]
  }
}
