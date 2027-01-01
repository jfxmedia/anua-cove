// The opaque pass and water share a pixel grid. Moving the lookup, even
// with a depth guard, stretches the bed around foreground silhouettes.
export const refractionGLSL = `
// Recover a nearby rock or sand pixel only while its own surface is
// underwater. Across a long ray or a sharp drop the column at entry
// is a poor guide to the submerged path. Keep the haze there.
float coastalBedConfidence(float wetDepth,float column,float levelChange,float span){
 return smoothstep(.004,.05,wetDepth)*(1.-smoothstep(.055,.28,wetDepth-column))*
        (1.-smoothstep(.10,.29,abs(levelChange)))*(1.-smoothstep(1.15,2.8,span));
}
// The eye-depth gap closes at the visible contact. Invert the surface
// pixel basis to measure distance perpendicular to it in world metres.
// Positive gap points into the water, so the rising lip tilts the other way.
vec2 rockMeniscus(vec2 dx,vec2 dy,vec2 change,float gap,float column,float exposed){
 float det=dx.x*dy.y-dx.y*dy.x;
 vec2 outward=(dy.yx*change.x-dx.yx*change.y)*vec2(1.,-1.)*sign(det);
 float norm=max(length(outward),1.e-12);
 float metres=abs(det)/norm;
 float distanceToFace=gap*metres;
 // Filter a capillary-length exponential along its normal. Preserve
 // integrated tilt when the contact is narrower than a pixel.
 // A diagonal contact spans the same distance under camera rotation.
 float span=length(change);
 float width=.0027+.5*span*metres;
 float contact=smoothstep(.001,.009,column)*smoothstep(0.,.012,exposed);
 // Reject silhouettes and nearly parallel beds, including flat sand.
 contact*=1.-smoothstep(.024,.08,span);
 // At steep faces a long eye ray can still be close in world space.
 // Fade before the caller stops evaluating the contact.
 contact*=1.-smoothstep(.05,.08,gap);
 contact*=1.-smoothstep(2.,5.,metres);
 return -outward/norm*(.26*contact*.0027/width)*exp(-distanceToFace/width);
}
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
#ifdef SEA_PROFILE_BED_LIGHT
// Diagnostic only: bypass the lighting reconstruction, never the shared pixel.
vec3 rawBedLight(ivec2 pixel){
 return readLight(texelFetch(under,pixel,0).rgb);
}
#endif
`
