// Short water waves, not a projected noise or an extra caustic texture.
// Seven independent gravity-capillary carriers curve continuously under
// two broad travelling phase fields. Different directions and spacings
// avoid repeated orthogonal interference. Both optical consumers share
// the complete analytic gradient of this hypothetical height field.
//
// kx,kz, amplitude (metres), omega (radians/sec), phase, phase-field gains.
export const causticCarriers = Object.freeze([
  [1.316189,10.719498,.009997947,10.297509,.82,2.10,.65],
  [-10.165816,9.479777,.006784584,11.685562,2.12,-1.70,2.60],
  [14.162403,8.849652,.005289351,12.812585,5.37,1.05,-1.94],
  [-18.735813,6.087635,.003973946,13.921475,4.66,-2.30,.82],
  [21.447627,1.499764,.003604235,14.547528,.37,1.20,-1.25],
  [8.278806,-20.490763,.002817949,14.750531,3.24,-.75,1.30],
  [12.188143,19.505106,.002068813,15.050117,5.83,1.30,-.55],
].map(Object.freeze))
export const causticPhaseFields = Object.freeze([
  [.81,1.43,2.34,.60],
  [1.91,-.67,3.17,2.30],
].map(Object.freeze))
const vector = (v) => 'vec'+v.length+'('+v.map(x=>x.toFixed(9)).join(',')+')'
const comp = (start,end,component) => vector(causticCarriers.slice(start,end).map(m=>m[component]))
const phaseComp = (component) => vector(causticPhaseFields.map(m=>m[component]))

// Same eleven scalar transcendental lanes as the reference (seven
// cosines plus four warp sines). Here the two auxiliary sine lanes
// generate the phases and their two cosine lanes supply the derivative.
// The normal is the gradient of h=sum amplitude*sin(carrier phase).
export const causticSpectrumGLSL = `
vec2 windPointAt(vec2 p,vec2 wake){return p-.076*wake;}
vec2 windSlope(vec2 p,float tm,out vec2 ripplePoint){
 vec2 qx=${phaseComp(0)},qz=${phaseComp(1)};
 vec2 envelope=p.x*qx+p.y*qz-${phaseComp(2)}*tm+${phaseComp(3)};
 vec2 bend=sin(envelope),derivative=cos(envelope);
 // Carry the slow phase distortion across the grid. Interpolate this
 // position, never the rapidly varying crest and trough intensities.
 ripplePoint=p+vec2(.036,.031)*bend;
 vec4 kx=${comp(0,4,0)}, kz=${comp(0,4,1)};
 vec4 wa=${comp(0,4,5)}, wb=${comp(0,4,6)};
 vec4 c=cos(p.x*kx+p.y*kz+bend.x*wa+bend.y*wb-${comp(0,4,3)}*tm+${comp(0,4,4)})*${comp(0,4,2)};
 vec3 sx=${comp(4,7,0)}, sz=${comp(4,7,1)};
 vec3 sa=${comp(4,7,5)}, sb=${comp(4,7,6)};
 vec3 f=cos(p.x*sx+p.y*sz+bend.x*sa+bend.y*sb-${comp(4,7,3)}*tm+${comp(4,7,4)})*${comp(4,7,2)};
 vec2 response=derivative*vec2(dot(c,wa)+dot(f,sa),dot(c,wb)+dot(f,sb));
 return seaWind.x*vec2(dot(c,kx)+dot(f,sx)+dot(response,qx),
                       dot(c,kz)+dot(f,sz)+dot(response,qz));
}
`

// The 10 cm projection grid undersamples 16–22 cm waves.
// Resolve this weak band at the map texel instead (2.5–5 cm). Amplitudes
// in metres are tuning values. Use the same dispersion as the grid.
const ripples = [
  // wavelength, heading (radians), amplitude, phase
  [.162, 1.17, .00145, .42],
  [.193, 2.56, .00182, 2.79],
  [.218, .035, .00191, 5.06],
].map(([length, heading, amplitude, phase]) => {
  const k = 2 * Math.PI / length
  return {
    x: k * Math.cos(heading), z: k * Math.sin(heading), amplitude, phase,
    omega: Math.sqrt(9.81 * k + 7.2e-5 * k ** 3),
  }
})
const band = key => vector(ripples.map(wave => wave[key]))

export const rippleLensGLSL = `
const vec3 rippleX=${band('x')},rippleZ=${band('z')},rippleA=${band('amplitude')};
vec3 rippleAngles(vec2 p){return p.x*rippleX+p.y*rippleZ;}
vec3 ripplePhase(vec2 p,float tm){return rippleAngles(p)-${band('omega')}*tm+${band('phase')};}
float rippleStrength(float depth,float air,float wind,float creek){
 // A draining film cannot support these waves. In deeper water the
 // longer, explicitly projected lenses take over before this band folds.
 return smoothstep(.015,.09,depth)*(1.-smoothstep(.30,.72,depth))*
        (1.-smoothstep(.03,.46,air))*(1.-creek)*clamp(wind,0.,1.25);
}
vec3 rippleWeights(vec2 dx,vec2 dy){
 // Phase swept across one pixel, including foreshortening and folds.
 vec3 span=max(abs(rippleAngles(dx)),abs(rippleAngles(dy)));
 return rippleA*(1.-smoothstep(vec3(1.72),vec3(2.85),span));
}
vec2 rippleSlope(vec2 p,float tm,vec3 weights){
 vec3 slope=weights*cos(ripplePhase(p,tm));
 return vec2(dot(slope,rippleX),dot(slope,rippleZ));
}
vec3 rippleTravel(vec3 n,vec3 light,vec3 ray,float path,float strength){
 if(strength<=0.)return vec3(0.);
 // Snell's normal coefficient converts tilt into ray displacement.
 // The intersection also moves along the refracted azimuth as the
 // ray tilts. Limit each band's reach before its first strong fold.
 float bend=max(0.,-dot(ray,n)-dot(n,light)/1.333);
 vec3 along=rippleAngles(ray.xz/max(.55,-ray.y));
 vec3 k2=rippleX*rippleX+rippleZ*rippleZ;
 return strength*min(.11*k2,path*bend*(k2+along*along));
}
float rippleFocus(vec2 p,float tm,vec3 weights,vec3 travel){
 // For h=A sin(k.p-wt), convergence follows -laplacian(h). Travel
 // includes the directional k² term. Each lens redistributes unit flux.
 // Treat the slowly bent coordinates as locally constant translations.
 vec3 gain=1.+travel*weights*sin(ripplePhase(p,tm));
 return gain.x*gain.y*gain.z;
}
`

// Numeric oracle for the exact shared height and slope, using identical
// constants. These helpers are only used by tests and CPU optical study.
export function shortWaveField(x,z,t){
 const q=causticPhaseFields.map(([kx,kz,w,phase])=>kx*x+kz*z-w*t+phase)
 const b=q.map(Math.sin),d=q.map(Math.cos)
 let height=0,sx=0,sz=0
 for(const [kx,kz,a,w,phase,ma,mb] of causticCarriers){
  const angle=x*kx+z*kz-w*t+phase+ma*b[0]+mb*b[1]
  const v=a*Math.cos(angle)
  height+=a*Math.sin(angle)
  sx+=v*(kx+ma*d[0]*causticPhaseFields[0][0]+mb*d[1]*causticPhaseFields[1][0])
  sz+=v*(kz+ma*d[0]*causticPhaseFields[0][1]+mb*d[1]*causticPhaseFields[1][1])
 }
 return {height,sx,sz}
}
