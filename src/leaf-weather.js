// Art direction per material. Shade response, moisture retention, tendency
// to bead, film strength, then water texture repeats in U and V. A panel
// spanning 30 cm needs about three repeats for millimetre-sized droplets.
export const leafWeather = {
  frond:     [.42, .62, .73, .48, 34, 32],
  'coastal-leaf': [.51, .77, .78, .52, 4, 5],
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
varying vec2 caughtRain;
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
 #elif defined(FROND) || defined(COAST_PALM)
  if(uv.x>=.875)response=vec4(.08,.54,.30,.38);
 #elif defined(RIDGE_LEAF)
  if(uv.y<.5){
   // Silver underside of a trumpet leaf, waxy sea grape, then gumbo limbo.
   if(uv.x<.5)response=gl_FrontFacing?vec4(.57,.78,.60,.58):vec4(0.,.44,.08,.16);
   else response=vec4(.41,.59,.96,.38);
  }
 #elif defined(EPIPHYTE)
  // Upper row of herbarium.js, from the rhizome to the creek bank.
  if(uv.y<.5){
   if(uv.x<.25)response=vec4(.87,1.,.42,.84);        // mature resurrection fern
   else if(uv.x<.5)response=vec4(.59,.92,.54,.68);  // emerging frond
   else if(uv.x<.75)response=vec4(.82,.70,.92,.34); // maidenhair
   else response=vec4(.72,1.,.24,.88);              // spikemoss
  }else if(uv.x>=.75)response=vec4(0.,.59,.20,.46);
  else if(uv.x>=.5)response=uv.y<.75?vec4(.88,.97,.86,.65):vec4(.72,1.,.09,.80);
  else if(uv.x>=.25)response=vec4(.72,.93,.89,.67);
  else if(uv.x>=.125)response=vec4(.36,.83,.23,.54);
 #elif defined(SWARD)
  if(uv.x>=.75)response=vec4(.14,.52,.23,.37);
 #endif
 return response;
}
`

// The banana, heliconia and ginger meshes wind along the rib first.
// Their front faces point down. The epiphyte bed winds across the rib first.
export const leafFacesGLSL = `
 #if defined(MUSA) || defined(BLADE)
  #ifdef MUSA
   bool lowerBlade=gl_FrontFacing && coord.x<.5;
  #else
   bool lowerBlade=gl_FrontFacing && coord.y<.5;
  #endif
  if(lowerBlade){
   // A pale bloom of wax on the lower surface. Retain the contrast of
   // the thicker, less transmissive ribs and the scanned dry margins.
   float bloom=smoothstep(.14,.87,tissue)*(1.-.55*wet);
   base=mix(base,vec3(.76,1.08,.84)*base.g,.26*bloom);
   rough=mix(rough,.63,.32*bloom);
  }
 #elif defined(EPIPHYTE)
  if(coord.y<.5 && coord.x<.25){
   // Use the existing amber rows on mature lobes. The raised sori are
   // brown on the scaly underside, faint dimples on the upper face.
   float sori=smoothstep(.70,.84,tex.r/max(.12,tex.g))*
              smoothstep(.009,.027,abs(coord.x-.125));
   if(gl_FrontFacing){
    base*=mix(vec3(1.),vec3(.53,1.32,1.),sori);
   }else{
    base=mix(base,vec3(.83,1.04,.72)*base.g,.26);
    base*=mix(vec3(1.),vec3(1.22,.53,.36),sori);
    rough=mix(rough,.75,.39+.36*sori);
    tissue*=1.-.52*sori;
   }
  }else if(coord.y>=.5 && coord.x>=.125 && coord.x<.25){
   // Dry Tillandsia scales scatter silvery light. Wet scales reveal
   // green tissue. Flowers also use this strip, with distinct tints.
   float leaf=step(.85*max(tint.r,tint.b),tint.g);
   float water=smoothstep(.12,.78,dew);
   vec3 scales=vec3(.91,1.,.97)*dot(base,vec3(.23,.65,.12));
   vec3 pigment=mix(base,scales,.53*(1.-water));
   base=mix(base,pigment*mix(vec3(1.),vec3(.56,.92,.54),water),leaf);
   rough=mix(rough,.78,.61*leaf*(1.-water));
  }
 #endif
`

export const leafWaterGLSL = `
 // Macroscopic pigment follows long-term enclosure, not the moving
 // shadow map. Keep bronze growth, variegation and red spathes distinct.
 float chlorophyll=smoothstep(.015,.43,(base.g-max(base.r,base.b))/(base.g+.016));
 float shadeLeaf=chlorophyll*habit.x*shelter;
 base*=mix(vec3(1.),vec3(.47,.71,.76),shadeLeaf);
 base*=1.-.14*rainFilm;
 rough=mix(rough,.16,rainFilm);
 spec=mix(spec,.0204,rainFilm);
 #ifndef STALK
  // A surface film smooths the cuticle between the raised, optically
  // distinct droplets. The scan still controls the dry finish and veins.
  float layer=dew*habit.w*(1.-.49*smoothstep(.52,.85,rough));
  wet=max(wet,layer);
  base*=1.-.13*layer;
  rough=mix(rough,max(.235,.58*rough),layer*(1.-rainFilm));
  spec=mix(spec,.029,layer*(1.-rainFilm));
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
