// Permanent colonies on the spring blocks. p is relative to the lower
// shelf and the still pool. Only the optics follow individual impacts.
export const mossHabitatGLSL = `
float mossCover(vec3 p,float up,float path,float cleft,float restDepth,float sky,
                float lobes,float shoots){
 // Stable refuges on the flanks of the surveyed runoff. Clefts shelter
 // vertical fans and wick water farther than convex, sunlit stone does.
 float pocket=clamp(.78*cleft+.24*max(0.,up)+.27*(1.-sky),0.,1.);
 float margin=abs(p.z)+.19*(.5-lobes)-.22*pocket;
 float side=smoothstep(.12,.37,abs(p.z)+.08*cleft+.11*(lobes-.5));
 float reach=1.-smoothstep(.65,1.25,margin+.26*max(0.,p.y-1.28));
 // Leave the exposed plunge toe, polished channels and deep soffits bare.
 float toe=.13*(1.-smoothstep(.38,.84,abs(p.z)))*(1.-pocket);
 float above=smoothstep(.075,.22,-restDepth-toe)*(1.-smoothstep(1.55,1.89,p.y));
 float splash=side*reach*above*smoothstep(-.68,-.12,up);
 float scour=smoothstep(.26,.65,path-.10*cleft);
 // Favour broad, connected colonies. Keep leaf-scale noise at the margin.
 float density=.80*lobes+.16*shoots+.28*pocket+.33*splash;
 return (1.-scour)*splash*smoothstep(.74,.98,density);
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
