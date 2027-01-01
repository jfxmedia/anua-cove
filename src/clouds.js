import { Vector4 } from 'three'
import { rng, smooth } from './coast.js'
import { sampleCloudNoise as noise } from './cloud-noise.js'
import { cloudBase as base } from './shower-field.js'
import { vapourBand } from './rain-cycle.js'

// Metres above the sea. Most of the march resolves the shallow cumuli.
// The inversion and ice are optically thin crossings behind the towers.
const inversion = 1810, ice = 10200
const cells = 2039, curls = 527, steps = 14
const wrap = x => x - Math.floor(x)
const day = hour => Math.cos(hour * Math.PI / 12)

// Reconstruct the field from wind travel, including on a seek. Updrafts
// carry the coarse lobes past the condensation level. Moist, organized
// regions lose less water to entrainment and can reach the inversion.
export function cloudField(seed) {
  const stormCell = new Vector4()
  const random = rng(seed)
  const phase = Array.from({ length: 10 }, random)
  const body = new Vector4(), edge = new Vector4(), lift = new Vector4(), deck = new Vector4()
  function update(t, travel, moisture, storm, observer, hour = 12, remnants = 0) {
    const x = observer?.x ?? 0, z = observer?.z ?? 0
    const region = noise(phase[0] - travel.x / 18500,
      phase[1] - travel.y / 18500, phase[6] - t / 74000, 3)
    const bank = Math.max(smooth(.756, .864, region), smooth(.52, .785, storm))
    // A small evening maximum near the base. The air aloft responds
    // later, with a deeper mixed layer toward the end of the night.
    const evening = .5 + .5 * day(hour - 18)
    const beforeDawn = .5 + .5 * day(hour - 4)
    const aloft = .38 * vapourBand(t - 96) + .24 * moisture + .38 * beforeDawn
    const organized = smooth(.24, .88, aloft + .26 * (region - .5) + .38 * bank)
    const threshold = .802 - .061 * moisture - .04 * (region - .5) - .021 * evening - .42 * bank
    // The tilt breaks axial repeats. Wrap only after integrating travel.
    const east = (x - 35 * travel.x) / cells, south = (z - 35 * travel.y) / cells
    body.set(wrap(phase[0] + east), wrap(phase[1] + south),
      wrap(phase[2] - .00062 * t + .29 * east - .17 * south), threshold)
    edge.set(wrap(phase[3] + (x - 30 * travel.x) / curls),
      wrap(phase[4] + (z - 30 * travel.y) / curls), wrap(phase[5] - .0041 * t), bank)
    // A wet core leaves water aloft after the rain clears. Keep this
    // separate from the rising column so the base can evaporate first.
    const residue = organized + (1 - organized) * remnants
    lift.set(495 + 590 * organized, .14 + .12 * region + .04 * day(hour - 14),
      organized, residue)
    // Ice filaments cross the trades at a different speed. Stretch
    // along their own wind axis, with slow evolution through the tile.
    const along = (.92 * x + .392 * z - 18 * t) / 36400
    const across = (.92 * z - .392 * x + 1.4 * t) / 8200
    const damp = noise(phase[7] - t / 27300, phase[8], phase[9] - t / 41900, 3)
    deck.set(wrap(phase[7] + along), wrap(phase[8] + across),
      wrap(phase[9] + .47 * along - .29 * across - .00014 * t),
      smooth(.28, .76, damp + .10 * (aloft - .5)))
  }
  return { body, edge, lift, deck, stormCell, update }
}

// Sample each column in the frame of the rising air. The broad channel
// marks regions of sustained lift. Edges in dry air erode first. A small
// horizontal distortion follows the lobe as it grows, even in calm air.
function low({ body, edge, lift, stormCell }, x, z, h, blur) {
  const y = h * lift.x
  const east = (x - y * lift.y) / cells, south = (z + .36 * y * lift.y) / cells
  const a = body.x + east, b = body.y + south
  const c = body.z + .39 * y / cells + .29 * east - .17 * south
  const raw = noise(a, b, c, 0), core = noise(a, b, c, 3)
  const mass = raw + (core - raw) * (.15 * blur)
  const erosion = .15 * (1 - .73 * blur)
  const profile = .085 * (1 - smooth(0, .09, h)) +
    h * h * (.46 - .34 * core - .17 * lift.z + .17 * h * h)
  // Retain thin patches when the filter averages away small wet peaks.
  let excess = mass - body.w - profile + .047 * blur * (1 - edge.w)
  // Condensation follows the shower up to the existing inversion.
  // Preserve small-scale erosion and entrainment on the outer lobes.
  if (stormCell?.w > 0) {
    const a = (x - stormCell.x - y * lift.y) / stormCell.z
    const b = (z - stormCell.y + .36 * y * lift.y) / stormCell.z
    const core = 1 - smooth(.12, 1, a*a + b*b + .52*h*h)
    excess += stormCell.w * core * (.69 - .2*h)
  }
  if (excess <= -.035 - erosion) return 0
  const top = 1 - smooth(.81, 1, h)
  if (excess >= .095 + erosion) return top
  const curl = noise(edge.x + x / curls + .18 * (core - .5),
    edge.y + z / curls + .14 * (mass - .5), edge.z + y / curls, 1)
  return smooth(-.035, .095, excess + erosion * (2 * curl - 1)) * top
}

// Look back into the same lifted air mass. Over the age of a remnant
// the top has outrun its parent. Broad wet cores can leave ragged sheets
// after the narrower rising plume has fallen apart underneath them.
function outflow({ body, lift }, x, z) {
  const drift = lift.x * .74 * lift.y + 112 * (1.35 + .85 * lift.w)
  const east = (x - drift) / cells, south = (z + .36 * drift) / cells
  const a = body.x + east, b = body.y + south
  const c = body.z + .39 * .74 * lift.x / cells + .29 * east - .17 * south + 112 * .00062
  const feed = .38 * noise(a, b, c, 0) + .62 * noise(a, b, c, 3)
  return lift.w * smooth(.69, .86, feed + .06 * lift.w + .42 * (.76 - body.w))
}

function filaments({ deck }, x, z) {
  const east = (.92 * x + .392 * z) / 36400, south = (.92 * z - .392 * x) / 8200
  const a = deck.x + east, b = deck.y + south, c = deck.z + .47 * east - .29 * south
  const fibre = .48 * noise(a, b, c, 0) + .32 * noise(a, b, c, 2) + .20 * noise(a, b, c, 3)
  return deck.w * smooth(.57, .81, fibre)
}

// The exact dome quadrature, once per frame for the observer's
// view of the disc. Optional diagnostics separate the optical depths.
export function cloudTransmission(field, ray, layers, dx = 0, dz = 0) {
  const rise = Math.sqrt(ray.y * ray.y + .012)
  // Grazing rays quickly disappear into marine haze. Limit their
  // resolved span, and filter away curls smaller than a march interval.
  const depth = field.lift.x
  const span = depth / Math.sqrt(ray.y * ray.y + (depth / 1500) ** 2)
  const footprint = span * span * (1 - ray.y * ray.y) + (.58 * depth) ** 2
  const blur = smooth(320, 1310, Math.sqrt(footprint))
  const bottom = base / rise
  let optical = 0
  for (let i = 0; i < steps; i++) {
    const u = (i + .5) / steps
    const h = u * (.58 + .42 * u)
    const range = bottom + h * span
    const density = low(field, dx + ray.x * range, dz + ray.z * range, h, blur)
    optical += density * (.58 + .84 * u)
  }
  optical *= 19 / (steps * rise)
  const sheet = field.lift.w > 0 ? 1.18 * outflow(field,
    dx + ray.x * inversion / rise, dz + ray.z * inversion / rise) / rise : 0
  const icePath = ice / Math.sqrt(ray.y * ray.y + .024)
  const high = field.deck.w > 0 ? .205 * filaments(field,
    dx + ray.x * icePath, dz + ray.z * icePath) / (rise + .15) : 0
  if (layers) layers.set(optical, sheet, high)
  const beam = Math.exp(-optical - sheet - high)
  return beam * smooth(.002, .025, beam)
}

export const cloudsGLSL = `
uniform vec4 cloudBody,cloudEdge,cloudLift,cloudDeck,stormCell;
vec3 risingAir(vec2 p,float y){
 vec2 q=(p-vec2(1.,-.36)*(y*cloudLift.y))/${cells}.;
 return cloudBody.xyz+vec3(q,.39*y/${cells}.+dot(q,vec2(.29,-.17)));
}
float cloudDensity(vec3 p,float h,float blur,bool detail){
 if(h>=1.)return 0.;
 vec4 n=textureLod(skyMap,risingAir(p.xy,p.z),0.);
 float mass=mix(n.r,n.a,.15*blur);
 float erosion=.15*(1.-.73*blur);
 float profile=.085*(1.-smoothstep(0.,.09,h))+
   h*h*(.46-.34*n.a-.17*cloudLift.z+.17*h*h);
 float excess=mass-cloudBody.w-profile+.047*blur*(1.-cloudEdge.w);
 if(stormCell.w>0.){
   vec2 d=(p.xy-stormCell.xy-vec2(1.,-.36)*p.z*cloudLift.y)/stormCell.z;
   float core=1.-smoothstep(.12,1.,dot(d,d)+.52*h*h);
   excess+=stormCell.w*core*(.69-.2*h);
 }
 // Erosion is bounded by +/- .15. Skip both dry air and saturated
 // cores. Distant shadow taps integrate the coarse lobe only.
 if(excess<=-.035-erosion)return 0.;
 float top=1.-smoothstep(.81,1.,h);
 if(excess>=.095+erosion)return top;
 if(detail){
   vec2 flow=vec2(.18,.14)*(vec2(n.a,mass)-.5);
   float curl=textureLod(skyMap,cloudEdge.xyz+p/${curls}.+vec3(flow,0.),0.).g;
   excess+=erosion*(2.*curl-1.);
 }
 return smoothstep(-.035,.095,excess)*top;
}
float outflowDepth(vec2 p){
 vec3 q=risingAir(p-vec2(1.,-.36)*(112.*(1.35+.85*cloudLift.w)),.74*cloudLift.x);
 q.z+=112.*.00062;
 vec4 n=textureLod(skyMap,q,0.);
 float feed=dot(n.ra,vec2(.38,.62));
 return cloudLift.w*smoothstep(.69,.86,feed+.06*cloudLift.w+.42*(.76-cloudBody.w));
}
float iceDepth(vec2 p){
 vec2 axis=vec2(dot(p,vec2(.92,.392))/36400.,dot(p,vec2(-.392,.92))/8200.);
 vec3 q=cloudDeck.xyz+vec3(axis,dot(axis,vec2(.47,-.29)));
 vec4 n=textureLod(skyMap,q,0.);
 return cloudDeck.w*smoothstep(.57,.81,dot(n.rba,vec3(.48,.32,.20)));
}
// Accumulate front to back. The nonlinear spacing puts most of the
// samples near the cloud base, weighted by the step's actual length.
vec4 projectedCloud(vec3 v,vec2 offset){
 if(v.y<=0.)return vec4(0.,0.,0.,1.);
 float rise=sqrt(v.y*v.y+.012);
 float span=cloudLift.x/sqrt(v.y*v.y+square(cloudLift.x/1500.));
 float footprint=square(span)*(1.-v.y*v.y)+square(.58*cloudLift.x);
 float blur=smoothstep(320.,1310.,sqrt(footprint));
 #ifdef CELESTIAL_DOME
 const int taps=${steps};
 const bool detail=true;
 #else
 // The mirror uses the dome. Average fine erosion out of the
 // small specular fallback on rocks, dew and distant water.
 const int taps=3;
 const bool detail=false;
 #endif
 float through=1.,sunlitCloud=0.,height=0.;
 float path=19./(float(taps)*rise);
 vec3 light=sun.xzy;
 for(int i=0;i<taps;i++){
   float u=(float(i)+.5)/float(taps);
   float h=u*(.58+.42*u);
   vec3 p=vec3(offset+v.xz*(${base}./rise+h*span),h*cloudLift.x);
   float density=cloudDensity(p,h,blur,detail);
   if(density>0.){
     float opacity=1.-exp(-path*density*(.58+.84*u));
     float contribution=through*opacity;
     #ifndef CLOUD_SHADOW
     float shade=density;
     #ifdef CELESTIAL_DOME
     float dh=sun.y/cloudLift.x;
     shade=.24*density+.92*cloudDensity(p+light*52.,h+dh*52.,blur,true)
                      +.78*cloudDensity(p+light*151.,h+dh*151.,blur,false);
     #endif
     // A broad, less attenuated lobe approximates light scattered
     // back into the darker parts of a cloud.
     sunlitCloud+=contribution*(.79*exp(-2.65*shade)+.21*exp(-.72*shade));
     height+=contribution*h;
     #endif
     through-=contribution;
     if(through<.001)break;
   }
 }
 #ifndef CLOUD_SHADOW
 float cover=1.-through;
 float forward=sat(dot(v,sun));
 float elevation=smoothstep(0.,.08,sun.y);
 sunlitCloud=mix(.24*cover,sunlitCloud,elevation);
 float rim=elevation*(pow(forward,32.)+.86*pow(forward,260.));
 float bank=cloudEdge.w;
 if(stormCell.w>0.){
   vec2 d=(offset+v.xz*(${base}./rise)-stormCell.xy)/stormCell.z;
   bank=max(bank,stormCell.w*(1.-smoothstep(.09,1.15,dot(d,d))));
 }
 vec3 tint=mix(vec3(1.,.965,.92),vec3(1.,.52,.235),warm);
 tint=mix(tint,vec3(.37,.57,.9),darkness);
 vec3 fill=ambient*(cover*(1.15-.32*bank)+.79*height);
 vec3 beam=tint*air*(1.-.82*bank)*(.34*cover+1.71*sunlitCloud+1.23*height+rim*(1.9*sunlitCloud+.58*cover*through));
 vec3 radiance=fill+beam;
 #endif

 // Upper layers only show through gaps. Thin ice can still catch the
 // last direct sunlight when the low deck is in the Earth's shadow.
 if(through>=.001){
   float shelf=0.,iceCloud=0.;
   if(cloudLift.w>0.){
     float tau=1.18*outflowDepth(offset+v.xz*(${inversion}./rise))/rise;
     shelf=through*(1.-exp(-tau));
     through-=shelf;
   }
   if(cloudDeck.w>0. && through>=.001){
     vec2 farPoint=offset+v.xz*(${ice}./sqrt(v.y*v.y+.024));
     float tau=.205*iceDepth(farPoint)/(rise+.15);
     iceCloud=through*(1.-exp(-tau));
     through-=iceCloud;
   }
   #ifndef CLOUD_SHADOW
   vec3 lightTint=tint*air*(1.-.65*bank);
   radiance+=shelf*(ambient*1.38+lightTint*(.91+.6*rim));
   radiance+=iceCloud*(ambient*1.55+lightTint*(1.35+rim));
   float dusk=1.-smoothstep(-.005,.07,solar.y);
   float upperSun=shelf*smoothstep(-.026,-.012,solar.y)+iceCloud*smoothstep(-.061,-.038,solar.y);
   radiance+=vec3(1.,.36,.16)*upperSun*dusk*(.26+.69*sat(dot(v,solar)));
   #endif
 }
 #ifdef CLOUD_SHADOW
 return vec4(through*smoothstep(.002,.025,through));
 #else
 float distanceFade=smoothstep(.012,.17,v.y);
 radiance=mix(horizon*.84*(1.-through),radiance,distanceFade);
 return mix(vec4(0.,0.,0.,1.),vec4(radiance,through),smoothstep(0.,.045,v.y));
 #endif
}
vec4 cloudRay(vec3 v){
 return projectedCloud(v,vec2(0.));
}
`
