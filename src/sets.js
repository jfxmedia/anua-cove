import { smooth } from './coast.js'

// Admit one large disturbance at the offshore boundary. Keep its origin
// fixed through drawdown and release. A repeated input cannot add height,
// restart the clock, or queue a second wave behind the first.
const duration = 12
const lead = 0.85
const height = 0.56
let launch = -Infinity
const frame = { origin: 0, amplitude: 0 }
let stamp = NaN
export function sendWave(t) {
  if (!Number.isFinite(t) || t < launch + duration) return false
  launch = t
  stamp = NaN
  return true
}
export function clearWave() {
  launch = -Infinity
  stamp = NaN
}

// One clock for JS, Wasm and the surface shader.
export function manualWave(t) {
  if (stamp === t) return frame
  stamp = t
  const age = t - launch
  const blend = age > 0 && age < duration ? smooth(0, lead, age) * (1 - smooth(9, duration, age)) : 0
  frame.origin = blend ? launch + lead : 0
  frame.amplitude = height * blend
  return frame
}

// The ordinary train is always present. Only an explicit input adds
// a pulse and temporarily displaces the coincident smaller crest.
export function longWave(tau, shoal, along, info, lag = 0, wave = null) {
  if (info) {
    info.spent = info.setHeight = info.trainRate = 0
    info.trainWeight = 1
  }
  if (!wave?.amplitude) return 0
  const age = tau - wave.origin
  if (Math.abs(age) > 5.1) return 0
  const amplitude = wave.amplitude
  // The atlas maps about 52 cm of water to 0.3 and the waterline to 1.
  // A 56 cm swell starts spilling on that outer shelf. Spread its head
  // into the bore progressively, before it reaches the shallow solver.
  const broken = smooth(0.3, 1, shoal)
  const front = 3.25 - 0.75 * shoal
  const tail = 4.36 + 0.72 * broken
  // Water drawn down ahead of a set feeds a longer shoulder behind
  // the crest. Keep the draw inside the 5.1 s support of the pulse.
  const q = 0.3 + 0.1 * broken
  const shoulder = 0.25 * (5.1 - front)
  const width = age < 0 ? front + shoulder / q : tail
  const u = age / width
  // The top outruns the base in shallow water. Transfer time from
  // the rising face to the back, preserving both ends and pulse area.
  // Relax the skew as the falling lip loses its momentum on the flat.
  const pitch = smooth(0.44, 0.81, shoal) * (1 - smooth(0.87, 1, shoal))
  const lead = q * front * 0.41 * pitch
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
      info.trainRate = rate
      info.trainWeight = keep
    }
    info.rate += scale * 6 * ((q * u * b * b) / width - (peak * v * a * a) / side)
    // Remember the incident size through the break. The falling set
    // must not pitch again as a small roller in the next shallows.
    info.setHeight = amplitude * smooth(0, 0.45, a)
  }
  const surge = scale * (peak * a * a * a - q * b * b * b)
  // Estimate how far down the trailing face the supplying water has
  // fallen, in units of the positive pulse width. Leave the trough alone.
  if (info && lag > 0 && surge > 0.012) {
    const back = (age + lag) / (tail * q)
    info.spent = smooth(0.08, 0.68, back) * smooth(0.012, 0.09, surge)
  }
  return surge
}
export const setsGLSL = `
uniform vec2 bigWave;
vec3 longWave(float tau,float shoal,float along,float lag,inout vec2 train){
 float age=tau-bigWave.x,amplitude=bigWave.y;
 if(amplitude==0.||abs(age)>5.1)return vec3(0.);
 float broken=smoothstep(.3,1.,shoal);
 float front=3.25-.75*shoal;
 float tail=4.36+.72*broken;
 float extent=age<0.?front:tail;
 float phase=abs(age)/extent;
 if(phase<.86){
   float p=max(0.,(phase-.52)/.34);
   float load=smoothstep(0.,.2,amplitude);
   float keep=1.-load*(1.-p*p*(3.-2.*p));
   float rate=load*6.*p*(1.-p)*sign(age)/(.34*extent);
   train=vec2(train.x*keep,train.y*keep+train.x*rate);
 }
 float q=.3+.1*broken;
 float shoulder=.25*(5.1-front);
 float width=age<0.?front+shoulder/q:tail;
 float u=age/width;
 float pitch=smoothstep(.44,.81,shoal)*(1.-smoothstep(.87,1.,shoal));
 float lead=q*front*.41*pitch;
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
`

// Keep the player triplet at its existing offset in the worker frame.
// The native sampler skips the nine reserved lanes preceding it.
export function writeSetClock(t, frame, offset) {
  const { origin, amplitude } = manualWave(t)
  frame[offset + 9] = origin
  frame[offset + 10] = 1
  frame[offset + 11] = amplitude
}
