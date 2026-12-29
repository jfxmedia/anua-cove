// The same directional shelter used when the mirror runs out of scenery.
// Airborne water gets sky fill through the canopy independently of sunlight.
// With an open horizon the multiplier is one. A vertical film sees less sky.
export const sprayLightGLSL = `
float skyAccess(vec3 shelter,vec2 direction){
 return clamp(1.-shelter.x-dot(direction,shelter.yz),0.,1.);
}
vec3 sprayFill(vec3 shelter,vec3 n){
 float opening=skyAccess(shelter,n.xz);
 float hemi=.57+.43*n.y;
 float fill=(.22+.78*opening)*hemi;
 return mix(vec3(.91,1.02,.97),vec3(1.),opening)*fill;
}
`

// An emitted parcel stands for several beads. At a distance integrate
// their projected area in a soft filter, not a single unresolved point.
// Return diameter (scene pixels), stretch along velocity and coverage.
export const splashFootprintGLSL = `
vec3 splashFootprint(float radius,float projected,float stretch,float distanceToEye){
 float resolved=smoothstep(.35,1.65,projected);
 float group=smoothstep(.0014,.0058,radius);
 float width=mix(1.87+.46*group,max(1.87,projected),resolved);
 float streak=stretch*mix(.52,1.,resolved);
 float fade=1.-smoothstep(9.,16.,distanceToEye);
 float coverage=mix((.21+.51*group)*fade,1.,resolved);
 return vec3(min(23.,width*(1.+streak)),streak,coverage);
}
`
