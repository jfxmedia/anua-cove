import { falls } from './jungle-creek.js'

// The inlet partitions flow by the 3/2 power of head above each groove.
// Continue the same drawdown into the approaching reach, holding the
// upstream pool fixed. Q=.12 over .82 m gives ~13 cm critical depth.
// Bend the water over the last few such depths, keeping the surveyed
// full-flow height at release.
export function brinkLift(run, fraction) {
  if (run >= .64) return 0
  const x = Math.min(1, Math.max(0, (run - .16) / .48))
  const head = .062 * (1 - Math.max(0, fraction) ** (2 / 3))
  return (.021 * run / (.108 + Math.abs(run)) - head) * (1 - x * x * (3 - 2 * x))
}

export const brinkGLSL = `
uniform float creekScale;
float brinkLift(float run){
 float head=.062*(1.-pow(max(0.,creekScale),2./3.));
 return (.021*run/(.108+abs(run))-head)*(1.-smoothstep(.16,.64,run));
}
`

// The channel and free sheet share a travelling chart in metres. Negative
// run is the short unsupported shoulder. Two oblique trains and a transverse
// disturbance converge into the two low notches. Return height and both
// derivatives together so a crest turns light as it passes over the edge.
export const brinkFoldGLSL = `
vec3 brinkFold(vec2 p,float clock){
 float run=p.x-${falls.x},z=p.y-${falls.z}.;
 float strength=(1.-smoothstep(.48,1.23,run))*(1.-smoothstep(.36,.64,abs(z)));
 // The launch speed is fixed. Discharge changes head and amplitude.
 // Scaling the clock with discharge would reverse waves during drawdown.
 float v=${falls.speed};
 float phase=run+.17*run*run+.014*sin(14.*z);
 vec3 k=vec3(37.,54.,18.);
 vec3 lateral=vec3(24.,-37.,48.);
 vec3 u=k*phase+lateral*z+vec3(36.,57.,17.)*v*clock;
 vec3 a=vec3(.0027,.00115,.00165)*strength*(.62+.38*creekScale);
 vec3 slope=a*cos(u);
 return vec3(dot(a,sin(u)),dot(slope,k)*(1.+.34*run),
             dot(slope,lateral)+.196*cos(14.*z)*dot(slope,k));
}
`

// The creek draws over an opaque depth sample. The sheet composites
// over the same pixel. Carry a single moving interface across both draws.
export const brinkLightGLSL = `
// The inlet strip owns the whole bend. Use world metres so the
// reflection transfers while the two surfaces still overlap.
float inletWeight(float run){
 return 1.-smoothstep(.022,.118,run);
}
vec4 brinkLight(vec3 p,vec3 eye,vec3 shade){
 float run=p.x-${falls.x},side=p.z-${falls.z}.;
 float lod=clamp(log2(max(1.,1.1*length(cameraPosition-p))),0.,4.);
 vec2 chart=vec2(side,-run-${falls.speed}*t);
 vec4 a=chopAt(chart*vec2(1.93,.57),lod)-.5;
 vec4 b=chopAt(chart*vec2(4.61,.69)+.056*a.rg,lod+.75)-.5;
 vec2 slope=brinkFold(p.xz,t).yz+vec2(.38,.98)*(a.ba+.57*b.ab);
 slope.x+=.058+.002268/square(.108+abs(run))+max(-run,0.)*4.2;
 vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
 vec3 ray=reflect(-eye,n);
 float ct,f=waterFresnel(sat(abs(dot(n,eye))),ct);
 float sky=1.-sat(shade.x+dot(shade.yz,ray.xz));
 float open=smoothstep(.01,.51,ray.y)*sky;
 vec3 reflected=ambient*vec3(.14,.19,.12);
 if(open>.001)reflected=mix(reflected,skyColor(ray,0.),open);
 // The small rounded ribs catch skylight even when their centre
 // points into the canopy. As the sheet turns, their highlights
 // narrow and stretch along the current into the waterfall.
 float ridge=smoothstep(-.13,.26,b.b+.48*a.g+.64*b.r);
 float turn=1.-smoothstep(.06,.30,run);
 float shoulder=1.-smoothstep(.018,.18,abs(dot(n,eye)-.61-.25*b.a));
 float skyStreak=(.086+.31*shoulder+.24*abs(slope.y))*(.14+.86*ridge);
 skyStreak*=(.21+.79*turn)*smoothstep(-.14,.47,ray.y)*(.64+.36*sky);
 float added=(1.-f)*skyStreak;
 vec3 source=ambient*vec3(2.19,2.23,2.28);
 return vec4((reflected*f+added*source)/(f+added),f+added);
}
`
