// The opaque pass and water share a pixel grid. Moving the lookup, even
// with a depth guard, stretches the bed around foreground silhouettes.
export const refractionGLSL = `
float eyeDistance(float z){
 return clip.x*clip.y/((clip.x-clip.y)*z+clip.y);
}
float bedDepth(ivec2 pixel){
 return eyeDistance(texelFetch(depth,pixel,0).r);
}
vec3 bedLight(ivec2 pixel,float baseDepth,vec3 direct){
 vec2 uv=(vec2(pixel)+.5)/size;
 return localLight(texelFetch(under,pixel,0),uv,baseDepth,direct);
}
`
