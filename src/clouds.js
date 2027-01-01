import { Vector4 } from 'three'
import { rng, smooth } from './coast.js'
import { sampleCloudNoise } from './cloud-noise.js'

// Metres, measured up from sea level. Soften the grazing path to keep the
// distant bank finite as it disappears into the marine haze.
const base = 725, depth = 340, cells = 2039, curls = 527, steps = 18
const wrap = x => x - Math.floor(x)

// Two independently moving coordinates into the same periodic volume.
// Keep the phase bounded before sending floats to the shader. Wind travel
// is the integrated island breeze, so gusts never jump after a long visit.
export function cloudField(seed) {
  const random = rng(seed)
  const phase = Array.from({ length: 7 }, random)
  const body = new Vector4(), edge = new Vector4()
  function update(t, travel, moisture, storm, observer) {
    const x = observer?.x ?? 0, z = observer?.z ?? 0
    // Larger humid regions can hold a ceiling even outside the local shower.
    const region = sampleCloudNoise(phase[0] - travel.x / 18500,
      phase[1] - travel.y / 18500, phase[6] - t / 74000, 3)
    const bank = Math.max(smooth(.756, .864, region), smooth(.52, .785, storm))
    const threshold = .781 - .064 * moisture - .04 * (region - .5) - .42 * bank
    // Tilt the slice through the large lobes. Crossing a whole tile along
    // either horizontal axis now reaches a different part of its depth.
    const east = (x - 35 * travel.x) / cells, south = (z - 35 * travel.y) / cells
    body.set(wrap(phase[0] + east), wrap(phase[1] + south),
      wrap(phase[2] - .00062 * t + .29 * east - .17 * south), threshold)
    edge.set(wrap(phase[3] + (x - 30 * travel.x) / curls),
      wrap(phase[4] + (z - 30 * travel.y) / curls), wrap(phase[5] - .0041 * t), bank)
  }
  return { body, edge, update }
}

// Mirror cloudDensity at the light direction once per frame. Optical depth
// cuts the beam for the whole island lighting pipeline without GPU readback.
export function cloudTransmission({ body, edge }, ray) {
  const rise = Math.sqrt(ray.y * ray.y + .012)
  const span = depth / Math.sqrt(ray.y * ray.y + .0625)
  let optical = 0
  for (let i = 0; i < steps; i++) {
    const h = (i + .5) / steps
    const range = base / rise + h * span
    const x = ray.x * range, z = ray.z * range
    const a = body.x + x / cells, b = body.y + z / cells
    const c = body.z + (h * depth + .29 * x - .17 * z) / cells
    const d = edge.x + x / curls, e = edge.y + z / curls, f = edge.z + h * depth / curls
    const mass = .60 * sampleCloudNoise(a, b, c, 0) + .24 * sampleCloudNoise(a, b, c, 1) +
      .16 * sampleCloudNoise(a, b, c, 3) + .09 * (sampleCloudNoise(a, b, c, 2) - .5)
    const curl = .19 * (sampleCloudNoise(d, e, f, 1) - .5) + .11 * (sampleCloudNoise(d, e, f, 2) - .5)
    const profile = .11 * h * h + .12 * h ** 4 + .09 * (1 - smooth(0, .13, h))
    const density = smooth(-.035, .095, mass + curl - body.w - profile)
    optical += density * (1 - smooth(.81, 1, h))
  }
  const beam = Math.exp(-optical * (15 / steps) / rise)
  return beam * smooth(.002, .025, beam)
}

export const cloudsGLSL = `
uniform vec4 cloudBody,cloudEdge;
float cloudDensity(vec3 p,float h){
 vec3 lobe=vec3(p.xy,p.z+dot(p.xy,vec2(.29,-.17)));
 vec4 n=textureLod(skyMap,cloudBody.xyz+lobe/${cells}.,0.);
 float mass=dot(n,vec4(.60,.24,.09,.16))-.045;
 float profile=.11*h*h+.12*square(h*h)+.09*(1.-smoothstep(0.,.13,h));
 float excess=mass-cloudBody.w-profile;
 // Even the brightest edge sample cannot condense this much dry air.
 if(excess<-.185)return 0.;
 vec4 small=textureLod(skyMap,cloudEdge.xyz+p/${curls}.,0.);
 float curl=dot(small.gb-.5,vec2(.19,.11));
 return smoothstep(-.035,.095,excess+curl)*(1.-smoothstep(.81,1.,h));
}
// RGB is in-scattered radiance, alpha is remaining transmittance. The
// mirror shares the dome. Small specular fallback rays use a short integral.
vec4 cloudRay(vec3 v){
 if(v.y<=0.)return vec4(0.,0.,0.,1.);
 float rise=sqrt(v.y*v.y+.012);
 // Compress the distant layer thickness to limit gaps between samples.
 float span=${depth}./sqrt(v.y*v.y+.0625);
 #ifdef CELESTIAL_DOME
 const int taps=${steps};
 #else
 const int taps=4;
 #endif
 float through=1.,sunlitCloud=0.,height=0.;
 float path=15./(float(taps)*rise);
 for(int i=0;i<taps;i++){
   float h=(float(i)+.5)/float(taps);
   vec3 p=vec3(v.xz*(${base}./rise+h*span),h*${depth}.);
   float density=cloudDensity(p,h);
   if(density>0.){
     float opacity=1.-exp(-path*density);
     float contribution=through*opacity;
     float shade=density;
     #ifdef CELESTIAL_DOME
     // Probe into the sun-facing lobe and the deeper bank behind it.
     vec3 light=sun.xzy;
     shade=.25*density+.95*cloudDensity(p+light*49.,h+sun.y*49./${depth}.)+
            .75*cloudDensity(p+light*128.,h+sun.y*128./${depth}.);
     #endif
     sunlitCloud+=contribution*exp(-2.4*shade);
     height+=contribution*h;
     through-=contribution;
     if(through<.001)break;
   }
 }
 float cover=1.-through;
 float forward=sat(dot(v,sun));
 float elevation=smoothstep(0.,.08,sun.y);
 sunlitCloud=mix(.24*cover,sunlitCloud,elevation);
 float rim=elevation*(pow(forward,32.)+.86*pow(forward,260.));
 float bank=cloudEdge.w;
 vec3 tint=mix(vec3(1.,.965,.92),vec3(1.,.52,.235),warm);
 tint=mix(tint,vec3(.37,.57,.9),darkness);
 vec3 fill=ambient*(cover*(1.19-.32*bank)+.77*height);
 vec3 beam=tint*air*(1.-.82*bank)*(.42*cover+1.76*sunlitCloud+1.35*height+rim*(1.9*sunlitCloud+.58*cover*through));
 float distanceFade=smoothstep(.012,.17,v.y);
 vec3 light=mix(horizon*.84*cover,fill+beam,distanceFade);
 return mix(vec4(0.,0.,0.,1.),vec4(light,through),smoothstep(0.,.045,v.y));
}
`
