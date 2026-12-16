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
export function longWave(tau, shoal, along, info, lag = 0) {
  if (info) info.spent = 0
  const i = Math.floor(tau / period),
    age = tau - arrival(i)
  if (Math.abs(age) > 5.1) return 0
  const width = (age < 0 ? 3.25 - 0.75 * shoal : 4.36) * (0.85 + 0.3 * randomSet(i + 17))
  const u = age / width,
    q = 0.44 - 0.09 * shoal
  const a = Math.max(0, 1 - (u * u) / (q * q)),
    b = Math.max(0, 1 - u * u)
  const scale =
    ((0.217 + 0.074 * randomSet(i + 33)) * (0.88 + 0.16 * shoal) * (0.98 + 0.109 * along)) / (1 - q)
  // Equal integrated area above and below still water, with a steeper front.
  if (info) info.rate += ((scale * 6 * u) / width) * (q * b * b - (a * a) / (q * q))
  const surge = scale * (a * a * a - q * b * b * b)
  // Estimate how far down the trailing face the supplying water has
  // fallen, in units of the positive pulse width. Leave the trough alone.
  if (info && lag > 0 && surge > 0.012) {
    const back = (age + lag) / (4.36 * (0.85 + 0.3 * randomSet(i + 17)) * q)
    info.spent = smooth(0.08, 0.68, back) * smooth(0.012, 0.09, surge)
  }
  return surge
}
export const setsGLSL = `
float randomSet(float i){
  float j=mod(i,251.);
  return mod(37.*j*j+73.*j+31.,251.)/251.;
}
vec3 longWave(float tau,float shoal,float along,float lag){
 float i=floor(tau/57.);
 float age=tau-(57.*i+13.+31.*randomSet(i));
 if(abs(age)>5.1)return vec3(0.);
 float width=(age<0.?3.25-.75*shoal:4.36)*(.85+.3*randomSet(i+17.));
 float u=age/width, q=.44-.09*shoal;
 float a=max(0.,1.-u*u/(q*q)),b=max(0.,1.-u*u);
 float scale=(.217+.074*randomSet(i+33.))*(.88+.16*shoal)*(.98+.109*along)/(1.-q);
 float surge=scale*(a*a*a-q*b*b*b);
 float back=(age+lag)/(4.36*(.85+.3*randomSet(i+17.))*q);
 float loss=lag>0.?smoothstep(.08,.68,back)*smoothstep(.012,.09,surge):0.;
 return vec3(surge,scale*6.*u/width*(q*b*b-a*a/(q*q)),loss);
}
`

// Delays stored in the wave atlas are shorter than one set period.
// Evaluate the neighboring sets too so crossing a boundary is continuous.
export function writeSetClock(t, frame, offset) {
  const i = Math.floor(t / period)
  for (let j = i - 1; j <= i + 1; j++) {
    frame[offset++] = arrival(j)
    frame[offset++] = 0.85 + 0.3 * randomSet(j + 17)
    frame[offset++] = 0.217 + 0.074 * randomSet(j + 33)
  }
}
