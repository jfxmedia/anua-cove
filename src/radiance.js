// Store scene radiance in a reversible curve so MSAA works on RGBA8-only
// WebGL devices as well. 1.0 is diffuse white, 8.0 is still below code 241.
// Blending + bilinear reconstruction happen in the compressed domain.
export const radianceGLSL = `
vec3 storeLight(vec3 c) {
 c=clamp(c,vec3(0.),vec3(64.));
 return sqrt(c/(1.+c));
}
vec3 readLight(vec3 s) {
 vec3 u=s*s;
 return u/max(vec3(.015625),1.-u);
}
`
