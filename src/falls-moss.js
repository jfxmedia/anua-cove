// Permanent colonies on the spring blocks. p is relative to the lower
// shelf and the still pool. Only the optics follow individual impacts.
export const mossHabitatGLSL = `
float mossCover(vec3 p,float up,float path,float cleft,float restDepth,float sky,
                float lobes,float shoots){
 // The humid strip beside the chute narrows towards the high sill.
 // Leave the polished jet cores, submerged toe and deep soffits bare.
 float bank=abs(p.z)+.13*(.5-lobes);
 float side=smoothstep(.11,.38,abs(p.z)+.11*cleft+.09*(lobes-.5));
 float reach=1.-smoothstep(.83,1.26,bank+.19*max(0.,p.y-1.28));
 float above=smoothstep(.045,.21,-restDepth)*(1.-smoothstep(1.57,1.92,p.y));
 float splash=side*reach*above*smoothstep(-.68,-.12,up);
 float shelter=clamp(.75*cleft+.35*max(0.,up)+.19*(1.-sky),0.,1.);
 float scour=smoothstep(.35,.82,path-.15*cleft);
 // Fine shoots feather the margin. Rock hollows and inclined shelves
 // can support a continuous centre with occasional windows of stone.
 float density=.72*lobes+.28*shoots+.21*shelter+.30*splash;
 return (1.-scour)*splash*smoothstep(.72,.99,density);
}
vec3 mossColor(float light,float tip,float water){
 vec3 body=mix(vec3(.027,.050,.013),vec3(.108,.204,.041),light);
 vec3 blade=mix(body,vec3(.216,.310,.068),tip*tip);
 // Capillary water darkens the mat even between surface glints.
 return blade*mix(vec3(1.),vec3(.30,.43,.33),water);
}
`

export const fallsMossGLSL = `
uniform sampler2D fallsMoss;
${mossHabitatGLSL}
vec3 mossSwatch(vec3 p,vec3 w){
 return w.x*texture2D(fallsMoss,p.zy).rgb+w.y*texture2D(fallsMoss,p.xz).rgb+
        w.z*texture2D(fallsMoss,p.xy).rgb;
}
`
