import { cloudReceiver } from './cloud-shadow.js'

// The near march and falling drops share the two caster maps. Moving
// leaves open and close individual paths through a larger cloud gap.
export const shaftVisibility = `
float shaftVisibility(vec3 fixedP,vec3 movingP){
 float terrain=textureLod(shadowTex,fixedP,0.);
 if(terrain<=0.)return 0.;
 return min(terrain,textureLod(movingTex,movingP,0.));
}
`

// All distances are metres. The coastal haze and rain veil are already
// present on the scenery. Here we integrate only the directional source.
export const shaftsGLSL = cloudReceiver + shaftVisibility + `
uniform vec4 rainState;
uniform vec3 solar;

// Distant rays can project outside the surveyed sea at low sun. There
// is no evidence of an opening there. Never invent a bright storm rim.
float shaftGap(vec2 q){
 float edge=max(abs(q.x),abs(q.y));
 return textureLod(cloudShade,q+.5,0.).r*(1.-smoothstep(.40,.50,edge));
}

// Store a few metres of near cloud variation in registers. Fine detail
// comes from the moving leaves and drifting vapour at every forest tap.
float nearGap(vec3 gaps,float u){
 return mix(gaps.y,u<.5?gaps.x:gaps.z,abs(2.*u-1.));
}

// Stratify the longer path across the moving shadow survey. The ray is
// affine in chart space. Integrate attenuation analytically per interval,
// with a single exponential for the whole loop. No temporal light history.
float coastalShaft(vec2 start,vec2 slope,float span,float extinction,float dither){
 vec2 travel=slope*span;
 int count=phoneEffects?7:10;
 if(dot(travel,travel)<.000016)return shaftGap(start+.5*travel)*(1.-exp(-extinction*span));
 float stepT=exp(-extinction*span/float(count));
 vec2 delta=travel/float(count);
 float sum=0.,through=1.;
 for(int i=0;i<count;i++){
   // Decorrelate neighbouring intervals while keeping paused frames still.
   float jitter=fract(dither+.618034*float(i));
   sum+=through*shaftGap(start+delta*(float(i)+jitter));
   through*=stepT;
 }
 return sum*(1.-stepT);
}
`
