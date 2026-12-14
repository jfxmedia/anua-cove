// A short disturbance with a smooth start and stop. The same slot stays
// with a blade when its instanced batch is repacked for another camera.
// Binary fractions keep phase seeds exactly representable on the GPU.
import { smooth } from './coast.js'
const fract = (x) => x - Math.floor(x)

export function flutter(slot, x, z, t) {
  if (!slot) return 0
  const k = slot % 4096
  const seed = fract(k * (1597 / 4096))
  const clock = t * (0.083 + 0.093 * seed) + fract(k * (2531 / 4096))
  const coast = 1 - smooth(6, 15, Math.min(z, 65 - z, 44 - Math.abs(x)))
  const a = fract(k * (937 / 4096) + Math.floor(clock) * 0.382)
  const u = (fract(clock) - 0.5) / (0.046 + coast * 0.067)
  if (Math.abs(u) >= 1) return 0
  const envelope = 1 - u * u
  return envelope * envelope * a * (0.014 + 0.022 * coast) * Math.sin((5 + 4 * seed) * u + 6 * a)
}

export const windGLSL = `
#ifdef FOLIAGE
float flutter(float slot, vec2 p, float time) {
 float k=mod(slot,4096.);
 float seed=fract(k*(1597./4096.));
 float clock=time*(.083+.093*seed)+fract(k*(2531./4096.));
 float coast=1.-smoothstep(6.,15.,min(min(p.y,65.-p.y),44.-abs(p.x)));
 float u=(fract(clock)-.5)/(.046+.067*coast);
 if(abs(u)>=1. || slot==0.)return 0.;
 float a=fract(k*(937./4096.)+floor(clock)*.382);
 float envelope=1.-u*u;
 return envelope*envelope*a*(.014+.022*coast)*sin((5.+4.*seed)*u+6.*a);
}
#endif
`
