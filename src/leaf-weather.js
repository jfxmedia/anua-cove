// Art direction per material. Shade response, moisture retention, tendency
// to bead, film strength, then water texture repeats in U and V. A panel
// spanning 30 cm needs about three repeats for millimetre-sized droplets.
export const leafWeather = {
  frond:     [.42, .62, .73, .48, 34, 32],
  parlor:    [.84, .92, .74, .62,  6,  7],
  pachira:   [.63, .77, .64, .54, 10, 10],
  ramon:     [.72, .78, .58, .57,  8,  8],
  ridge:     [.46, .64, .70, .48,  7,  7],
  blade:     [.85, .96, .76, .68,  5,  8],
  musa:      [.65, .89, .91, .55, 22, 16],
  epiphyte:  [.78, .99, .56, .76,  7,  8],
  monstera:  [.93, .95, .96, .62, 10,  6],
  quequeste: [.91, .97, .92, .63,  5,  6],
  arum:      [.92, .95, .89, .61,  8,  8],
  fern:      [.76, 1.0, .39, .86, 12, 12],
  calathea:  [.98, .93, .83, .68, 10, 10],
  bloom:     [.87, .94, .88, .67,  9,  9],
  sward:     [.59, .72, .55, .56,  2,  9],
  grass:     [.41, .56, .52, .43, .2,  3],
}

// This layer changes reflected light only. It never writes opacity, motion,
// depth or the transmission channels in the registered Quixel charts.
export const leafWeatherGLSL = `
uniform vec4 leafFinish;
#ifndef STALK
 uniform vec2 dropScale;
 uniform sampler2D leafWater;
 varying vec2 dropOffset;
#endif
vec4 plantFinish(vec2 uv){
 vec4 response=leafFinish;
 #ifdef BLADE
  // Ginger, water-repellent taro, beach runners and dead litter.
  if(uv.y>=.5)response=uv.x<.5?vec4(.42,.61,.79,.45):vec4(0.,.53,.17,.43);
  else if(uv.x>=.5)response=vec4(.94,.85,1.,.26);
 #elif defined(MUSA)
  if(uv.x>=.5)response=vec4(.09,.56,.24,.44);
 #elif defined(FROND)
  if(uv.x>=.875)response=vec4(.08,.54,.30,.38);
 #elif defined(RIDGE_LEAF)
  if(uv.y<.5){
   // Silver underside of a trumpet leaf, waxy sea grape, then gumbo limbo.
   if(uv.x<.5)response=gl_FrontFacing?vec4(.57,.78,.60,.58):vec4(0.,.44,.08,.16);
   else response=vec4(.41,.59,.96,.38);
  }
 #elif defined(EPIPHYTE)
  if(uv.y<.5)response=vec4(.87,1.,.42,.84);
  else if(uv.x>=.75)response=vec4(0.,.59,.20,.46);
  else if(uv.x>=.5)response=uv.y<.75?vec4(.88,.97,.86,.65):vec4(.72,1.,.09,.80);
  else if(uv.x>=.25)response=vec4(.72,.93,.89,.67);
  else if(uv.x>=.125)response=vec4(.36,.83,.23,.54);
 #elif defined(SWARD)
  if(uv.x>=.75)response=vec4(.14,.52,.23,.37);
 #endif
 return response;
}
`

export const leafWaterGLSL = `
 // Macroscopic pigment follows long-term enclosure, not the moving
 // shadow map. Keep bronze growth, variegation and red spathes distinct.
 float chlorophyll=smoothstep(.015,.43,(base.g-max(base.r,base.b))/(base.g+.016));
 float shadeLeaf=chlorophyll*habit.x*shelter;
 base*=mix(vec3(1.),vec3(.47,.71,.76),shadeLeaf);
 #ifndef STALK
  // A surface film smooths the cuticle between the raised, optically
  // distinct droplets. The scan still controls the dry finish and veins.
  float layer=dew*habit.w*(1.-.49*smoothstep(.52,.85,rough));
  wet=max(wet,layer);
  base*=1.-.13*layer;
  rough=mix(rough,max(.235,.58*rough),layer);
  spec=mix(spec,.029,layer);
  vec2 liquidUV=coord*dropScale+dropOffset;
  vec2 dxDrop=dFdx(liquidUV),dyDrop=dFdy(liquidUV);
  vec3 dxPos=dFdx(pos),dyPos=dFdy(pos);
  float pixel=max(dot(dxDrop,dxDrop),dot(dyDrop,dyDrop));
  // Filter fine caps into the film before their normals start to flicker.
  float nearDrop=(1.-smoothstep(.000075,.00084,pixel))*
                 (1.-smoothstep(1.45,3.7,length(cameraPosition-pos)));
  float moisture=dew*(.73+.27*habit.z);
  if(nearDrop>.001 && moisture>.025){
   vec4 cap=textureGrad(leafWater,liquidUV,dxDrop,dyDrop);
   float fill=smoothstep(cap.a-.12,cap.a+.09,moisture);
   float amount=fill*nearDrop*habit.z;
   vec3 lensNormal;
   lensNormal.xy=(cap.xy*2.-1.)*amount;
   lensNormal.z=sqrt(max(.05,1.-dot(lensNormal.xy,lensNormal.xy)));
   waterBead=amount*smoothstep(.02,.42,cap.b);
   base*=1.+amount*(.16*cap.b-.115*smoothstep(.22,.63,length(cap.xy-.5)*2.));
   rough=mix(rough,.175,waterBead);
   spec=mix(spec,.024,waterBead);
   vec3 curved=perturbGrad(n,dxDrop,dyDrop,dxPos,dyPos,lensNormal);
   n=normalize(mix(n,curved,waterBead));
  }
 #endif
`
