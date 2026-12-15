// Extend only the study shaders. Fail loudly on a changed anchor rather
// than quietly benchmarking a missing effect.
import { channelBounds } from '../src/spring-layout.js'
const height = channelBounds.span / channelBounds.dx
export function change(source, anchor, addition) {
  if (source.split(anchor).length !== 2) throw new Error('Expected one shader anchor: ' + anchor)
  return source.replace(anchor, () => addition)
}

export function shade(plane, copy, enabled) {
  // The two materials already share their parameters.
  plane.uniforms.studyOn = copy.uniforms.studyOn = enabled
  const flag = 'uniform bool studyOn;\n'
  let ocean = flag + plane.fragmentShader
  // One damped correction of reflected-ray travel against mirror depth.
  // Reject jumps across thin canopy silhouettes or off the cached view.
  const ray = 'vec2 uv=.5+.5*hit.xy/max(.01,hit.w);'
  ocean = change(
    ocean,
    ray,
    ray +
      `
    if(studyOn && dir.w>.33 && travel<15. && max(abs(uv.x-.5),abs(uv.y-.5))<.49){
      float alpha=textureLod(source,uv,1.25).a;
      float dz=8.*alpha/max(.03,1.-alpha)-hit.w;
      float trust=1.-smoothstep(.18,.61,abs(dz)/max(.5,hit.w));
      float refined=clamp(travel+.78*trust*dz/dir.w,.035,24.);
      hit=start+dir*refined;
      uv=.5+.5*hit.xy/max(.01,hit.w);
    }`,
  )

  const silt = 'water=mix(water,air*vec3(.35,.306,.183)*(.43+.57*vis),.56*silt);'
  ocean = change(
    ocean,
    silt,
    silt +
      `
    vec2 fines=vec2(0.);
    if(studyOn && channel>0.){
      vec2 dims=vec2(textureSize(poolMap,0));
      vec2 st=clamp((p-springOrigin+.046*a)/${channelBounds.dx},vec2(.5),vec2(springWidth-.5,${height - 0.5}));
      fines=textureLod(poolMap,(st+vec2(dims.x-springWidth,${height}.))/dims,0.).rg;
      float opacity=1.-exp(-fines.r*min(.68,optical)*7.4);
      vec3 clay=air*vec3(.31,.213,.106)*(.38+.62*vis);
      water=mix(water,clay,opacity*(.89+.11*clamp(.5+b.y,0.,1.)));
    }`,
  )

  // Whitewater rolls over the leading face, then breaks apart in the
  // transported wake. Avoid painting the surface of the freshwater pool.
  const foam = 'foam*=1.-.985*headwater;'
  ocean = change(
    ocean,
    foam,
    foam +
      `
    if(studyOn){
      float curl=smoothstep(.034,.22,pulse.x)*smoothstep(.055,.35,pulse.y);
      float front=live*curl*smoothstep(.015,.15,column)*(1.-pool)*(1.-channel);
      float rim=front*smoothstep(.025,.28,length(gradient))*(.33+.47*fragments+.34*cellular);
      foam=max(foam,sat(rim*(.57+.63*spill)));
      foam=max(foam,fines.g*(.29+.58*cellular+.11*fragments));
      water+=direct*vis*vec3(.025,.095,.073)*front*(1.-foam);
    }`,
  )
  plane.fragmentShader = ocean
  // Double samples only for a submerged eye. Project each position to
  // the moving caustic field along the refracted sun, then integrate
  // with wavelength-dependent absorption along the view ray.
  const taps = 'for(int j=0;j<5;j++){'
  let volume = change(
    flag + copy.fragmentShader,
    taps,
    `
    vec3 shafts=vec3(0.);
    int steps=studyOn ? 10 : 5;
    for(int j=0;j<steps;j++){`,
  )
  volume = change(
    volume,
    'vec3 pt=cameraPosition+ray*(dist*(.1+float(j)*.2));',
    `
    float reach=dist*(float(j)+.5)/float(steps);
    vec3 pt=cameraPosition+ray*reach;`,
  )
  const gain = 'intensity+=max(0.,f-.56)*(1.-smoothstep(.37,.50,edge))*exp(-.17*abs(pt.y));'
  volume = change(
    volume,
    gain,
    gain +
      `
    if(studyOn){
      float energy=max(0.,f-.79)*(1.-smoothstep(.37,.5,edge));
      shafts+=energy*exp(-.19*abs(pt.y)-vec3(.32,.15,.11)*reach);
    }`,
  )
  const end = 'return mix(c,submerged,smoothstep(-.028,.064,eyeDepth));'
  volume = change(
    volume,
    'submerged+=vec3(.044,.15,.127)',
    'if(!studyOn) submerged+=vec3(.044,.15,.127)',
  )
  copy.fragmentShader = change(
    volume,
    end,
    `
    if(studyOn) submerged+=shafts*direct*vec3(.022,.088,.076)*(.13+.45*facing)*dist*.1;
    ` + end,
  )
}
