import { maxRimWidth } from './runup-edge.js'
import { shoreLookupGLSL } from './shore-pages.js'
import { bubblePatchGLSL } from './foam-relief.js'
import { bubbleLayer } from './material-arrays.js'
import { falls, pool } from './jungle-creek.js'

export const plungeReceiver = 'defined(GROUND) || (defined(RUNOFF) && (defined(STONE) || defined(PEBBLE)))'
export const plungeSandGLSL = `
// Use the surveyed basin as an outer guard only. The moving waterline
// and the local slope decide where grains can actually cover the bed.
float plungeBasin(vec2 p,float depth){
 vec2 at=(p-vec2(${pool.x},${pool.z}.))/vec2(${pool.rx},${pool.rz});
 float basin=1.-smoothstep(.77,1.13,dot(at,at));
 float shelf=1.-smoothstep(${falls.x}-.38,${falls.x},p.x);
 return basin*shelf*smoothstep(.014,.106,depth);
}
float plungeSand(vec2 p,float depth,float up){
 return plungeBasin(p,depth)*smoothstep(.54,.82,up);
}
// A persistent jet winnows the fines. Use the steady current survey
// and the cut below the resting pool level, so passing crests cannot
// shuffle individual grains or repaint the margins of the scour.
float coarseFraction(float speed,float bedY,float pocket){
 float jet=smoothstep(.11,.34,speed);
 float cut=smoothstep(.305,.53,${falls.y}-bedY);
 return smoothstep(.13,.88,.08+.22*jet+.65*cut+.81*pocket);
}
// The water bends the bright part of the sky toward the zenith.
// Let the existing surface projection modulate that lobe gently in
// broken light. Faces turned away see just the diffuse return.
float plungeFill(vec3 n,vec3 light,float flux,float beam){
 vec3 transmitted=vec3(.75*light.x,sqrt(.4375+.5625*light.y*light.y),.75*light.z);
 float lit=max(0.,dot(transmitted,n));
 float pattern=1.+.74*beam*clamp(flux-1.,-.74,1.36);
 return .066+.11*max(0.,n.y)+.38*lit*lit*pattern;
}
`

export const sandMoistureGLSL = `
// X is moisture in the grains, Y is free water on top. Outside the sand
// solve the incident wave is our only estimate of new contact. Hand off
// to the measured bed before the local height correction starts at .45.
vec2 sandMoisture(float depth,float sandWeight,vec2 history){
 vec2 incident=smoothstep(vec2(-.023,-.009),vec2(0.),vec2(depth));
 // Dry cells park the mesh 12 mm below the bed. Even that gap can
 // vanish over coarse ground triangles. Trust the bed through the
 // solver's 4 mm transition, then allow submersion to saturate both.
 float covered=smoothstep(.004,.014,depth);
 return max(history,mix(incident,vec2(covered),smoothstep(0.,.45,sandWeight)));
}
`

export const beachScanGLSL = `
// Each corner of an equilateral triangle owns one patch of beach. The
// neighbouring triangle reuses the same two patches along their edge.
// Derivatives come from continuous metres, before changing the UV frame.
TerrainSample beachScan(vec2 at,vec2 dx,vec2 dy,vec2 eye,float detailWeight){
 vec4 mean=vec4(214.,205.,190.,227.)/255.;
 vec4 flatBed=vec4(.5,.5,1.,.52);
 if(detailWeight<=0.)return TerrainSample(mean,flatBed);
 vec2 grid=vec2(at.x-.57735027*at.y,1.15470054*at.y)*1.23;
 vec2 cell=floor(grid),f=fract(grid);
 float side=step(1.,f.x+f.y);
 vec2 corner=cell+side;
 vec2 pair=mix(f,1.-f,side);
 // At most three contributions, averaging 3 * (1 - .185)^2 over a cell.
 vec3 weights=smoothstep(vec3(.185),vec3(.78),vec3(1.-pair.x-pair.y,pair));
 weights/=dot(weights,vec3(1.));
 vec2 delta=vec2(1.-2.*side,0.);
 vec4 color=vec4(0.),relief=vec4(0.);
 for(int i=0;i<3;i++){
   float weight=weights[i];
   if(weight<=0.)continue;
   vec2 id=corner+(i==0?vec2(0.):(i==1?delta:delta.yx));
   vec3 key=fract(vec3(id.xyx)*vec3(.1031,.11369,.13787));
   key+=dot(key,key.yzx+19.19);
   key=fract((key.xxy+key.yzz)*key.zyx);
   float layer=key.z<.52?SAND_COLOR:DUNE_COLOR;
   // Independent quarter turns keep the footprint and grain size intact.
   vec2 u=key.x<.5?vec2(1.,0.):vec2(0.,1.);
   u*=key.y<.5?-1.:1.;
   mat2 axis=mat2(u,vec2(-u.y,u.x));
   float scale=.53+.12*fract(13.*key.z);
   BiomeTap tap=BiomeTap(axis*at*scale+key.xy,axis*dx*scale,axis*dy*scale);
   vec4 bump=groundMap(layer+1.,tap);
   #ifndef MOBILE
    if(dot(eye,eye)>.00001){
      tap.uv+=axis*eye*(scale*.007*(bump.a-.52));
      bump=groundMap(layer+1.,tap);
    }
   #endif
   vec2 slope=transpose(axis)*((bump.rg-.5)*vec2(1.,-1.));
   bump.rg=.5+slope*vec2(1.,-1.);
   color+=weight*groundColor(layer,tap);
   relief+=weight*bump;
 }
 // A weighted average loses grain contrast where several patches meet.
 // Restore variance about the common palette, then let the mips settle.
 float gain=detailWeight*inversesqrt(dot(weights,weights));
 return TerrainSample(clamp(mean+(color-mean)*gain,0.,1.),
                     clamp(flatBed+(relief-flatBed)*gain,0.,1.));
}
`

// Source swatches contain diffuse RGB + roughness and GL normals + height.
// All samples, including the mirror, address the same world-space trail.
export const groundHelpers = `
#if ${plungeReceiver}
${plungeSandGLSL}
#endif
#ifdef GROUND
uniform bool showSurface;
uniform highp sampler2DArray shoreBubbles;
${bubblePatchGLSL}
${shoreLookupGLSL}
${sandMoistureGLSL}
// Read across the slope at texel centres. Filtering along the beach
// keeps the scallops continuous. One guard sample on each side covers
// a lip straddling the next cell, even after the water has drained.
float rimOnPage(vec3 st,vec2 axis,float side,float pixel){
 vec2 size=vec2(textureSize(shoreMap,0).xy);
 float fraction=dot(fract(st.xy*size-.5),axis);
 vec2 stepUV=axis/size;
 vec3 at=vec3(st.xy-fraction*stepUV,st.z+2.);
 vec3 delta=vec3(stepUV,0.);
 vec4 weights=vec4(textureLod(shoreMap,at-delta,0.).a,textureLod(shoreMap,at,0.).a,
                   textureLod(shoreMap,at+delta,0.).a,textureLod(shoreMap,at+2.*delta,0.).a);
 float amount=dot(weights,vec4(1.));
 float peak=dot(weights,vec4(-1.,0.,1.,2.))/max(.001,amount);
 float cell=mix(48.,136.,st.z)/size.x;
 float behind=(peak-fraction)*side*cell;
 float width=${maxRimWidth}*min(1.,amount);
 // Thin both sides inside the measured strip. Sub-pixel lips lose
 // contrast instead of growing to the size of a screen pixel.
 float inset=min(behind,width-behind);
 return smoothstep(0.,max(.44*width,pixel),inset);
}
// The two pages use different cell sizes. Reconstruct the pinned rim in
// metres on each before blending, just where tidalFront reads both pages.
float rimFootprint(vec2 p,vec3 bed,float pixel){
 ShoreLookup survey=shoreLookup(p);
 vec2 axis=abs(bed.x)>abs(bed.z)?vec2(1.,0.):vec2(0.,1.);
 float side=-sign(dot(bed.xz,axis));
 float value=rimOnPage(survey.primary,axis,side,pixel);
 if(!survey.overlap)return value;
 return mix(rimOnPage(vec3(survey.home,0.),axis,side,pixel),value,survey.weight);
}
uniform sampler2D printMap;
uniform highp sampler2DArray terrainMaps;
const float SAND_COLOR=0., SAND_RELIEF=1., DUNE_COLOR=2., SOIL_COLOR=4., SOIL_RELIEF=5.;
const float CLAY=6., HUMUS=8., LEAVES=10.;
// These three scans share the terrain array with sand. The full mip chains
// and pre-branch gradients keep the fine ridges stable at grazing angles.
struct TerrainSample { vec4 surface; vec4 relief; };
TerrainSample forestScan(float layer, mat2 axis, float scale, vec2 at, vec2 dx, vec2 dy, vec2 eye, float height){
 vec2 uv=axis*at*scale;
 vec2 u=axis*dx*scale, w=axis*dy*scale;
 vec4 bump=textureGrad(terrainMaps,vec3(uv,layer+1.),u,w);
 // Approximate a short ray to a raised fragment under the eye. All surface
 // channels follow the same point, including the normal of a curled leaf.
 if(dot(eye,eye)>.00001){
  uv+=axis*eye*(scale*height*(bump.a-.52));
  bump=textureGrad(terrainMaps,vec3(uv,layer+1.),u,w);
 }
 vec2 slope=transpose(axis)*((bump.xy-.5)*vec2(1.,-1.));
 bump.xy=.5+slope*vec2(1.,-1.);
 float pigmentScale=pigmentWidth();
 return TerrainSample(textureGrad(terrainMaps,vec3(uv,layer),u*pigmentScale,w*pigmentScale),bump);
}
#ifndef CLIFF
// The same clean limestone crop as the tufa boulders. Reflect the crop
// at its edges and turn the slope back to the world with the same signs.
// Take gradients before the fold so a seam never selects a coarser mip.
TerrainSample riverStone(vec2 p,vec2 dx,vec2 dy){
 mat2 frame=mat2(.96,.28,-.28,.96);
 vec2 crop=fract(.93*(frame*p))-.5;
 vec2 uv=vec2(.362,.653)+.444*abs(crop);
 vec2 scale=sign(crop)*(.444*.93);
 vec2 u=scale*(frame*dx),w=scale*(frame*dy);
 vec4 relief=textureGrad(normalTex,uv,u,w);
 vec2 slope=transpose(frame)*(sign(crop)*(relief.xy-.5)*vec2(1.,-1.));
 relief.xy=.5+slope*vec2(1.,-1.);
 float width=pigmentWidth();
 vec3 scan=textureGrad(albedo,uv,width*u,width*w).rgb;
 vec3 stone=mix(vec3(.41,.37,.32),scan,.57);
 return TerrainSample(vec4(stone,.78),relief);
}
#endif
// Take derivatives before wrapping atlas UVs or branching on material.
struct BiomeTap { vec2 uv; vec2 dx; vec2 dy; };
BiomeTap terrainTap(vec2 uv){
 return BiomeTap(uv,dFdx(uv),dFdy(uv));
}
vec4 groundMap(float layer, BiomeTap tap){
 return textureGrad(terrainMaps,vec3(tap.uv,layer),tap.dx,tap.dy);
}
// Keep relief and parallax gradients at the raster footprint. Only pull
// the diffuse scans (with their packed matte roughness) closer to the eye.
vec4 groundColor(float layer, BiomeTap tap){
 float pigmentScale=pigmentWidth();
 return textureGrad(terrainMaps,vec3(tap.uv,layer),tap.dx*pigmentScale,tap.dy*pigmentScale);
}
${beachScanGLSL}
uniform vec2 printCenter;
uniform vec3 heels[2];
// A short heel-to-ball capsule follows each planted foot. Keep the
// diffuse contact off the sand below raised feet and elevated supports.
float soleShade(vec3 p,vec2 middle,vec3 heel){
 vec2 d=p.xz-middle;
 if(dot(d,d)>.052)return 0.;
 vec2 axis=middle-heel.xz;
 d-=axis*clamp(dot(d,axis)/max(.001,dot(axis,axis)),-1.,1.);
 float planted=1.-smoothstep(.075,.16,heel.y-p.y);
 return planted*(1.-smoothstep(.0004,.0072,dot(d,d)));
}
BiomeTap biomeTap(vec2 uv,vec2 tile){
 return BiomeTap(.5*tile+.0078125+fract(uv)*.484375,dFdx(uv)*.484375,dFdy(uv)*.484375);
}
vec4 biomeTex(sampler2D bank,BiomeTap tap){
 return textureGrad(bank,tap.uv,tap.dx,tap.dy);
}
#endif

// Differentiate a scalar height in metres, using the actual deformed surface.
// Project its gradient into the tangent plane even on steep banks.
vec3 surfaceSlope(vec3 n,float h){
 vec3 dx=dFdx(pos),dy=dFdy(pos);
 vec3 a=cross(dy,n),b=cross(n,dx);
 float det=dot(dx,a);
 vec3 g=sign(det)*(a*dFdx(h)+b*dFdy(h))/max(abs(det),1.e-9);
 return g*inversesqrt(1.+dot(g,g)*1.7);
}
`
export const groundShader = `
  vec2 location=pos.xz;
  // The broad colour layer outlives all the sand mips. Break its
  // 21.74 m repeat on both axes without another texture read.
  vec2 broad=driftUV;
  if(pos.y<1.5){
    broad+=(1.-smoothstep(.8,1.5,pos.y))*(
       6.3*sin(mat2(.078,.104,-.093,.065)*location)+
       2.61*sin(mat2(.152,-.084,.107,.181)*location));
  }
  float macro=texture2D(grit,broad*.046).r;
  float grain=texture2D(grit,driftUV*1.43).b;
  float dapple=texture2D(grit,driftUV*.39).r;
  float feather=(macro-.5)*.32+(detail-.5)*.58+(dapple-.5)*.32+.114*(grain-.5);
  float soil=smoothstep(.015,.87,tint.r+feather)*smoothstep(.17,.73,pos.y);
  // Damp mineral earth shows through litter along the inland tread.
  // The cove and spring retain the original sand transition.
  float upland=max(smoothstep(25.,38.,pos.z),smoothstep(40.,64.,pos.x))*smoothstep(.85,2.,pos.y);
  float forest=max(smoothstep(28.,36.,pos.z),smoothstep(50.,65.,pos.x))*smoothstep(1.35,2.45,pos.y);
  float river=0.;
  #ifdef CLIFF
   float sandFringe=smoothstep(.08,.93,-tint.g+feather);
   upland*=1.-sandFringe;
   forest*=1.-sandFringe;
   soil*=1.-sandFringe;
  #else
   // The old inlet is forest above the new coastal fringe. Keep the
   // surveyed valley distinct from beach sand even at the lower bends.
   float spur=smoothstep(25.,32.,pos.x)*(1.-smoothstep(75.,84.,pos.x))*
              smoothstep(-23.,-14.,pos.z)*(1.-smoothstep(34.,44.,pos.z))*smoothstep(.34,.88,pos.y);
   upland=max(upland,spur);
   forest=max(forest,spur);
   river=smoothstep(.02,.35,-tint.b)*smoothstep(17.1,19.,pos.x);
  #endif
  float upperBed=smoothstep(16.4,18.,pos.z)*smoothstep(.14,.32,seaLine)*
    (1.-smoothstep(-.04,.22,pos.y-seaLine+.083*(grain-.5)));
  forest=max(forest*(1.-upperBed),river);
  soil=mix(mix(soil,1.,upland),.11,upperBed);
  float dry=smoothstep(-.16,.73,pos.y+macro*.37+detail*.27-.33);
  float shelly=smoothstep(.21,.9,tint.b+feather+.18*(dapple-.5))*smoothstep(.05,.32,pos.y);
  float rot=smoothstep(.17,.63,tint.g+feather*.87);
  float damp=smoothstep(.47,.86,tint.g+feather*1.17+.043*grain);
  float mat=smoothstep(.34,.87,tint.r+.93*feather);
  // A mountain floor triangle may span metres of beach. Read the same
  // nearby water surface as the sea mesh instead of stretching a wet
  // vertex over the entire triangle. Fade with the solver at its rim.
  float bankLevel=seaLine;
  float sandWeight=0.;
  vec4 front=tidalFront(location);
  bool roaming=inWindow(location);
  if(abs(pos.y)<.68 && (roaming ||
     all(lessThan(abs(location+poolOffset-.5*poolSize),.5*poolSize)) ||
     all(lessThan(abs(location+sandOffset-.5*sandSize),.5*sandSize)))){
    // Match the solved interior. The vertex already blends into the
    // incident sea, so taper the correction inside the overlap.
    float solved=poolMix(location)*(1.-channelMix(location));
    if(solved>0.){
      if(sandy(location))sandWeight=solved;
      float level=dot(basin(location).rg,vec2(65280.,255.))/32768.-1.;
      bankLevel=mix(bankLevel,level,smoothstep(.45,1.,solved));
    }
    // Fill the missing part of the fixed survey with the moving bed.
    // Both survey channels already include their edge fade.
    float outside=solved*(1.-shoreMask(shoreUV(location)));
    if(roaming && outside>0.){
      vec2 dims=vec2(textureSize(poolMap,0));
      vec2 start=dims-vec2(pathWidth,sandSize.y*basinScale(dims)+16.*windowSize.y);
      vec4 history=textureLod(poolMap,(start+8.*(location-surfOrigin))/dims,0.);
      coast.rg+=outside*history.ra;
      front.rgb+=outside*history.gbb;
    }
  }
  float depth=bankLevel-pos.y;
  vec2 offset=(location-printCenter)*.1;
  vec4 print=texture2D(printMap,offset+.5)*(1.-smoothstep(.41,.495,max(abs(offset.x),abs(offset.y))));
  print*=1.-smoothstep(.0,.045,depth);
  // A pressure depression and the much smaller displaced lip. The offset
  // affects surface relief only, never the shoreline or the physics bed.
  float printHeight=(.0035*print.g-.0135*print.r)*(.9+.20*grain);
  float nearDetail=1.-smoothstep(3.,8.,length(pos-cameraPosition));
  vec2 shift=v.xz*nearDetail/max(.42,dot(n,v));
  location+=shift*printHeight;
  vec2 soilUV=location*(.47*.78);
  vec2 duv=location*.48+vec2(.71,.14)*macro;
  vec2 shellUV=driftUV*.76+vec2(.13*detail,.23*macro);
  vec2 muv=location*.65+detail*.064;
  vec2 sandDx=dFdx(location),sandDy=dFdy(location);
  float sandPixel=max(dot(sandDx,sandDx),dot(sandDy,sandDy));
  float grains=1.-smoothstep(.0016,.0256,sandPixel);
  vec2 moveUV=shift*(1.-smoothstep(-.03,.24,depth));
  float sediment=0.,coarse=0.,bar=0.;
  if(upperBed>0. && depth>.014){
    sediment=plungeSand(location,depth,geometric.y);
    if(sediment>0.){
      // Broken ridges cross the outflow. The scoured centre exposes
      // more aggregate and retains less of the low, soft sand relief.
      vec2 band=vec2(.96,.18);
      float ridge=textureGrad(grit,driftUV*band,sandDx*band,sandDy*band).r-.5;
      float pocket=.66*(dapple-.5)+.44*(detail-.5)-.48*ridge;
      coarse=coarseFraction(length(creekFlow(location)),pos.y,pocket);
      bar=ridge*(1.-.74*coarse);
      // Keep coarse particles even below the original tidal datum.
      // The sand replaces all eight dry soil and litter samples here.
      soil*=1.-sediment;
      shelly=mix(shelly,.055+.945*coarse,sediment);
      moveUV=mix(moveUV,.52*shift,sediment);
    }
  }
  #ifndef MOBILE
   // Close to the eye, use the measured variation in relief to shift
   // the albedo and normal together. Keep UVs continuous at atlas seams.
   BiomeTap soilBed=terrainTap(soilUV);
   BiomeTap mulchBed=biomeTap(duv,vec2(0.)),shellBed=biomeTap(shellUV,vec2(1.));
   if(forest<1. && nearDetail>0.){
    if(soil>0.){
      soilUV+=moveUV*.007*(groundMap(SOIL_RELIEF,soilBed).a-.52);
      duv+=moveUV*.011*(biomeTex(strataN,mulchBed).a-.52);
    }
    if(shelly>0.)shellUV+=moveUV*.009*(biomeTex(strataN,shellBed).a-.52);
   }
  #endif
  // Inland, the forest scans completely replace the beach layers.
  // Keep the original coast samples through the entire transition.
  vec4 surface=vec4(0.),bumps=vec4(0.);
  if(forest<1. && soil<1.){
    TerrainSample beach=beachScan(location,sandDx,sandDy,moveUV,grains);
    surface=beach.surface;
    surface.rgb*=.91+.13*macro+.033*dry;
    bumps=beach.relief;
  }
  BiomeTap shellTap=biomeTap(shellUV,vec2(1.));
  if(shelly*grains>0. && soil<1. && forest<1.){
    vec4 gritColor=biomeTex(strata,shellTap);
    gritColor.rgb*=vec3(1.24,1.29,1.31);
    vec4 gritNormal=biomeTex(strataN,shellTap);
    float shellMix=shelly*grains*smoothstep(.19,.86,.51+gritNormal.a-bumps.a*.83);
    surface=mix(surface,gritColor,(.38+.18*sediment)*shellMix);
    bumps=mix(bumps,gritNormal,shellMix*(.54+.35*sediment));
  }
  // Eight forest-floor reads have exactly zero contribution on bare sand.
  BiomeTap mulchTap=biomeTap(duv,vec2(0.));
  BiomeTap decayTap=biomeTap(duv*1.29,vec2(1.,0.));
  BiomeTap shootsTap=biomeTap(muv,vec2(0.,1.));
  BiomeTap soilTap=terrainTap(soilUV);
  if(soil>0. && forest<1.){
    // Raised fragments of curled litter persist where the different
    // ground materials interleave. Fine humus settles in the hollows.
    vec4 mulch=biomeTex(strata,mulchTap);
    vec4 decay=biomeTex(strata,decayTap);
    vec4 shoots=biomeTex(strata,shootsTap);
    mulch.rgb*=vec3(.78,.85,.72);
    decay.rgb*=vec3(.88,.87,.83);
    shoots.rgb*=vec3(.86,1.,.77);
    vec4 coverN=biomeTex(strataN,mulchTap);
    mulch=mix(mulch,decay,rot*.66);
    mulch=mix(mulch,shoots,damp*.79);
    coverN=mix(coverN,biomeTex(strataN,decayTap),rot*.66);
    coverN=mix(coverN,biomeTex(strataN,shootsTap),damp*.79);
    vec4 humus=groundColor(SOIL_COLOR,soilTap);
    humus.rgb*=vec3(1.06,1.035,.99);
    vec4 dirtNormal=groundMap(SOIL_RELIEF,soilTap);
    mat=sat(mat+1.63*(coverN.a-dirtNormal.a)*mat*(1.-mat));
    surface=mix(surface,mix(humus,mulch,mat),soil);
    bumps=mix(bumps,mix(dirtNormal,coverN,mat),soil);
  }
  // On the ascent the packed mineral strip breaks up into mud containing
  // twigs, then a bed of overlapping leaves. Vary the border with physical
  // relief so individual leaves survive the transition without ghosting.
  vec2 drift=location+.095*vec2(detail-.5,macro-.5);
  vec2 across=dFdx(drift), along=dFdy(drift);
  float litter=0.,scour=0.;
  if(forest>0.){
    vec2 parallax=shift*(1.-smoothstep(3.,6.,length(pos-cameraPosition)));
    float edge=tint.r+.35*(grain-.5)+.32*(detail-.5)+.29*(dapple-.5);
    TerrainSample clay=forestScan(CLAY,mat2(.8,.6,-.6,.8),.77,drift,across,along,parallax,.011);
    // On the trodden strip, stony soil breaks through the finer clay.
    // Vary the footprint and orientation while keeping each normal aligned.
    float gravel=smoothstep(.397,.607,.51*detail+.29*macro+.20*dapple)*(1.-smoothstep(.32,.73,edge));
    #ifndef CLIFF
     if(river>0.){
       // Widening inside bars can retain fine sand in the clay. The
       // fixed coarseness survey follows speed, grade and bend. Ripples
       // move the wet line below, leaving sediment and litter in place.
       float cut=sat(-tint.b-.35+.49*(dapple-.5)+.35*(detail-.5)+.26*(grain-.5));
       float apron=river*(1.-smoothstep(.26,.86,edge));
       float sandbar=apron*(1.-smoothstep(.09,.39,cut));
       if(sandbar>0.){
         TerrainSample barSand=forestScan(SAND_COLOR,mat2(.28,.96,-.96,.28),1.16,
                                         drift,across,along,parallax,.005);
         sandbar=sat(sandbar+3.*sandbar*(1.-sandbar)*(barSand.relief.a-clay.relief.a));
         barSand.surface.rgb*=vec3(.64,.69,.72);
         clay.surface=mix(clay.surface,barSand.surface,sandbar);
         clay.relief=mix(clay.relief,barSand.relief,sandbar);
       }
       float face=1.-smoothstep(.82,.985,geometric.y);
       scour=apron*smoothstep(.56,.91,cut+.24*face+.38*(macro-.5));
       gravel=mix(gravel,smoothstep(.17,.54,cut)*(1.-scour),river);
       edge-=river*.23*cut;
     }
    #endif
    if(gravel>0.){
      TerrainSample patchSoil=forestScan(SOIL_COLOR,mat2(.28,-.96,.96,.28),.56,drift,across,along,parallax,.013);
      gravel=sat(gravel+3.2*gravel*(1.-gravel)*(patchSoil.relief.a-clay.relief.a));
      patchSoil.surface.rgb*=vec3(.77,.79,.85);
      clay.surface=mix(clay.surface,patchSoil.surface,gravel);
      clay.relief=mix(clay.relief,patchSoil.relief,gravel);
    }
    #ifndef CLIFF
     if(scour>0.){
       TerrainSample slab=riverStone(drift,across,along);
       scour=sat(scour+3.*scour*(1.-scour)*(slab.relief.a-clay.relief.a));
       // Keep the high frequencies of the clay scan as mineral grain
       // even where the 640-pixel outcrop supplies the larger fractures.
       slab.surface.rgb*=vec3(.79,.91,1.02)*(1.+.36*(clay.relief.a-.52));
       slab.relief.xy+=.34*(clay.relief.xy-.5);
       clay.surface=mix(clay.surface,slab.surface,scour);
       clay.relief=mix(clay.relief,slab.relief,scour);
     }
    #endif
    TerrainSample peat=forestScan(HUMUS,mat2(.6,-.8,.8,.6),.425,drift,across,along,parallax,.019);
    // Dark alluvium in low pockets, moss on sheltered benches. Use
    // the scanned mud and forest floor from the bank of terrain swatches.
    float mud=river*smoothstep(.41,.76,tint.g+.39*(macro-.5))*(1.-smoothstep(.52,.91,edge));
    if(mud>0.){
      peat.surface=mix(peat.surface,biomeTex(strata,shootsTap),mud);
      peat.relief=mix(peat.relief,biomeTex(strataN,shootsTap),mud);
    }
    float pocket=smoothstep(.39,.78,edge+.35*(macro-.5)+.45*(peat.relief.a-clay.relief.a));
    vec4 bank=mix(clay.surface,peat.surface,pocket);
    vec4 bankN=mix(clay.relief,peat.relief,pocket);
    bank.rgb*=mix(vec3(1.36,1.10,.89),vec3(1.50,1.53,1.55),pocket);
    // The highest leaf only adds .42 to the lip. Below .64-.42 even
    // the highest possible fragment cannot reach the centre of the path.
    if(edge>.22){
      TerrainSample shed=forestScan(LEAVES,mat2(1.),.435,drift,across,along,parallax,.026);
      float patchMix=smoothstep(.34,.65,dapple*.38+detail*.62)*(1.-river);
      if(patchMix>0.){
        TerrainSample fold=forestScan(LEAVES,mat2(-.6,.8,-.8,-.6),.514,drift,across,along,parallax,.024);
        patchMix=sat(patchMix+3.2*patchMix*(1.-patchMix)*(fold.relief.a-shed.relief.a));
        shed.surface=mix(shed.surface,fold.surface,patchMix);
        shed.relief=mix(shed.relief,fold.relief,patchMix);
      }
      if(river>0.){
        float fallen=river*smoothstep(.31,.73,dapple+.52*(macro-.5));
        shed.surface=mix(shed.surface,biomeTex(strata,mulchTap),fallen);
        shed.relief=mix(shed.relief,biomeTex(strataN,mulchTap),fallen);
      }
      litter=smoothstep(.64,.94,edge+.42*(shed.relief.a-bankN.a));
      shed.surface.rgb*=vec3(1.22,1.28,1.24);
      bank=mix(bank,shed.surface,litter);
      bankN=mix(bankN,shed.relief,litter);
    }
    surface=mix(surface,bank,forest);
    bumps=mix(bumps,bankN,forest);
  }
  base=linearize(surface.rgb)*(.89+.19*detail)*(.925+.14*grain);
  if(sediment>0.){
    // Restore the measured sand's local contrast around its packed
    // colour mean. A second, finer scan uses the same footprint for
    // mineral flecks and their normals, fading before subpixel shimmer.
    vec3 mean=vec3(214.,205.,190.)/255.;
    vec3 mineral=clamp(surface.rgb+.67*(surface.rgb-mean),.08,1.);
    float area=abs(sandDx.x*sandDy.y-sandDy.x*sandDx.y);
    float fine=nearDetail*(1.-smoothstep(.000009,.000169,max(.16*sandPixel,area)));
    if(fine>0.){
      TerrainSample gritBed=forestScan(SAND_COLOR,mat2(.8,-.6,.6,.8),1.93,
                                       location,sandDx,sandDy,vec2(0.),0.);
      vec3 facets=1.44*(gritBed.surface.rgb-mean)+.31*(gritBed.relief.a-.52);
      mineral=clamp(mineral+fine*facets,.08,1.);
      bumps.xy+=.73*fine*sediment*(gritBed.relief.xy-.5);
    }
    // Pale carbonate sand gives way to darker wet aggregate. Preserve
    // the mineral flecks and the scan's relief through the transition.
    mineral=mix(mineral,mineral*.78+vec3(.214,.216,.214),1.-coarse);
    base=mix(base,linearize(mineral)*(.87+.24*detail)*(.87+.24*grain),sediment);
  }
  base*=mix(vec3(1.),mix(vec3(.69,.49,.32),vec3(.36,.53,.39),mat),upland*(1.-forest));
  float steep=(1.-smoothstep(.55,.85,n.y))*(1.-sediment);
  vec3 scrub=mix(vec3(.053,.075,.028),vec3(.11,.155,.047),detail*macro);
  base=mix(base,scrub*(.6+.48*texture2D(grit,pos.xz*.23).g),steep*(1.-forest));
  // At a distance the unresolved blades and their shadows dominate
  // the leaf bed. Leave the mineral centre of the path visible.
  float thicket=forest*smoothstep(.56,.97,tint.r)*smoothstep(7.,19.,length(pos-cameraPosition));
  base*=mix(vec3(1.),mix(vec3(.22,.47,.25),vec3(.48,.93,.34),sat(.74*macro+.66*dapple-.18)),thicket);
  float pore=sat(.5+1.56*(.52-bumps.a)+.31*(.5-grain)+.23*print.r);
  float micro=smoothstep(.33,.95,pore);
  float reliefHeight=(bumps.a-.52)*(.0022+.0031*soil+forest*(.0027+.005*litter));
  // Capillary darkening lasts beyond the glossy water film. Soil
  // moisture follows the mapped hollows and morning humidity.
  float soilWater=soil*sat((.12+.46*damp+.39*tint.g)*(.65+.49*humidity)+.12*(dapple-.5));
  soilWater*=1.-forest*(.29+.35*litter);
  float poreWater=max(coast.r,.14*(1.-smoothstep(.01,.22,pos.y+detail*.071)));
  // Capillary moisture climbs the bank a few centimetres above the
  // free surface. Keep a wider dark zone behind the thin bright film.
  float streamBank=smoothstep(.23,2.32,pos.z)*smoothstep(1.93,3.64,pos.x)*
      (1.-smoothstep(10.7,12.48,pos.x))*(1.-smoothstep(16.04,17.65,pos.z));
  streamBank=max(streamBank,upperBed);
  float seep=streamBank*smoothstep(-.148,-.008,depth+.041*(grain-.54)+.047*(dapple-.37));
  poreWater=max(poreWater,seep);
  float retreat=smoothstep(.012,.091,-depth)*smoothstep(.005,.077,front.g-bankLevel);
  // The porous solver parks its dry mesh only 12 mm below the bed.
  // Expose the draining tracks while there is still a film to break up.
  float ebb=smoothstep(.001,.011,-depth)*smoothstep(.002,.025,front.g-bankLevel);
  retreat=max(retreat,ebb*(1.-soil)*smoothstep(.016,.17,front.r));
  float rill=.5;
  if(retreat*front.r>.001)rill=sandRill(pos.xz);
  float draining=retreat*(1.-streamBank);
  float retained=front.r*(1.-draining*(.84-.78*rill));
  vec2 moisture=sandMoisture(depth,sandWeight,vec2(poreWater,retained));
  float free=moisture.y;
  wet=max(soilWater,moisture.x);
  wet=sat(wet+(.62*micro-.16)*wet*(1.-wet)+print.b*(1.-wet)*.96+print.r*.19);
  // Rain first darkens porous material. Throughfall increases as the
  // overhead leaves fill. Let the existing water mesh own flooded pixels.
  float rainPool=0.,rainRun=0.,throughfall=0.;
  if(siteRain.x+siteRain.z>0. && depth<0.){
    float opening=sat(roomLight.r);
    float soaked=mix(siteRain.z*siteRain.z,siteRain.z,soil);
    float cover=mix(.27+.47*siteRain.y,1.,opening);
    throughfall=siteRain.x*cover;
    float bare=smoothstep(.001,.011,-depth);
    wet=max(wet,bare*sat(.56*soaked+.69*throughfall+.17*micro*soaked));
    // The interpolated plane meets the scan's low points first. The
    // displaced rim of a fresh footprint holds a separate shallow lens.
    float load=bare*smoothstep(0.,.065,siteRain.z);
    float pressed=min(-printHeight,.014*soaked)*smoothstep(.96,.998,geometric.y);
    float column=max(coord.x-printHeight,pressed);
    rainPool=load*smoothstep(.00005,.0017,min(column-reliefHeight,2.*column));
    // Flow comes from mapped confluences and full sills. Elevation
    // gives the phase a consistent direction down each changing slope.
    if(coord.y>.06 && nearDetail>0.){
      float surge=sin(218.*pos.y+6.7*t+4.3*dapple+1.8*grain);
      float thread=smoothstep(.28,.92,coord.y+.38*(micro-.5)+.12*surge);
      rainRun=bare*nearDetail*thread*(.84*throughfall+.16*siteRain.y)*(.82+.18*surge);
    }
    free=max(free,max(rainPool,.93*rainRun));
    wet=max(wet,max(rainPool,rainRun));
  }
  float liquid=sat(max(max(free,print.a),seep*seep*.53)+.22*soilWater*micro+.29*wet*wet*micro);
  float pooling=smoothstep(.09,.91,liquid+(.68*micro-.25)*liquid*(1.-liquid));
  float exposed=1.-smoothstep(-.003,.019,depth);
  film=exposed*sat(.17*wet*wet+.82*pooling);
  film*=1.-.36*draining*(1.-micro);
  float matte=clamp(surface.a*.91+.025-.07*soil,.43,.98);
  // Water retained in the low parts of the scanned litter darkens
  // individual leaves. Keep dry sand and the physical wet line independent.
  float mulchDamp=forest*litter*leafMoisture*sat(.23+.55*humidity)*(.53+.47*(1.-bumps.a));
  matte=mix(matte,.36,mulchDamp);
  base*=1.-.24*mulchDamp;
  rough=mix(matte,.53,.89*wet);
  rough=mix(rough,.195+.147*(1.-pore)+.047*grain,pooling*exposed);
  // Sample the GL maps in image-row order. Tangent +V points toward
  // increasing Z whereas the stored green points toward decreasing rows.
  vec3 slope=bumps.rgb*2.-1.;
  slope.y=-slope.y;
  slope.xy*=1.+.09*soil;
  #ifndef MOBILE
   BiomeTap fineTap=terrainTap(driftUV*2.68+vec2(.29*macro,.11*detail));
   if(nearDetail>0. && soil<1.){
    vec2 sandFine=groundMap(SAND_RELIEF,fineTap).rg*2.-1.;
    slope.xy+=vec2(sandFine.x,-sandFine.y)*.22*nearDetail*(1.-soil);
   }
  #endif
  float bedMark=streamBank*smoothstep(.013,.148,depth);
  // Crossbeds from successive small shifts of the sandy channel bed.
  float ruffle=sin(29.*pos.z+3.7*pos.x+1.7*sin(2.8*pos.x+.73*pos.z)+2.4*dapple+1.56*macro);
  float bedRelief=mix(.0018*ruffle*bedMark*(.18+.82*dapple)*(1.-river),.009*bar,sediment);
  reliefHeight*=1.+1.2*scour;
  reliefHeight*=1.+sediment*(.48+1.39*coarse);
  float lift=bedRelief+reliefHeight;
  vec3 shortSlope=surfaceSlope(n,lift);
  vec3 trackSlope=surfaceSlope(n,printHeight);
  vec3 tangent=vec3(slope.x,0.,slope.y);
  tangent-=n*dot(n,tangent);
  float flatten=1.-.57*pooling*exposed-.18*print.r;
  n=normalize(n+(tangent-shortSlope)*max(.16,flatten)-trackSlope);
  if(rainPool+rainRun>.001){
    vec2 rings=vec2(0.);
    if(throughfall>0. && nearDetail*rainPool>.01)
      rings=nearDetail*rainRipples(pos.xz,throughfall);
    n=normalize(mix(mix(n,geometric,.43*rainRun),vec3(rings.x,1.,rings.y),rainPool));
    rough=mix(rough,.132,max(.77*rainRun,rainPool));
    film=max(film,max(.79*rainRun,rainPool));
  }
  base*=1.-.082*coast.g*wet;
  vec3 bedTone=vec3(.89,1.057,1.101)*(.97+.05*ruffle);
  // Preserve warm mineral tones under the common wetting, sunlight,
  // caustic and absorption model. Darken the interstices of coarse beds.
  vec3 sandTone=mix(vec3(1.85,1.78,1.63),vec3(1.28,1.18,1.05),coarse);
  sandTone*=1.+.49*bar-.24*coarse*micro;
  base*=mix(vec3(1.),mix(bedTone,sandTone,sediment),bedMark);
  base*=1.-.107*seep*(1.-bedMark);
  base*=mix(vec3(1.),mix(vec3(.47,.454,.428),vec3(.55,.59,.56),soil),wet);
  base*=1.-.13*micro-.39*print.r+.13*print.g;
  base*=1.-.14*soil*damp;
  subsurface=smoothstep(.014,.127,depth);

  // Stranded foam breaks up on the grains behind the outgoing wave.
  float stranded=draining*front.r*smoothstep(-.16,.014,front.b-pos.y);
  float residue=smoothstep(.0,.09,-depth)*coast.g*coast.g;
  residue=max(residue,stranded*(.27+.53*rill)*sqrt(coast.g));
  vec3 strand=texture2D(grit,pos.xz*.96+.033*vec2(detail,grain)).rgb;
  if(showSurface)base=mix(base,vec3(.58,.61,.57),residue*.73*smoothstep(.63,1.12,strand.g*.88+.55*strand.b));
  // Only the last foamy crossing on exposed sand can leave a cluster.
  float lip=min(1.,1.6*front.a)*(1.-streamBank)*(1.-soil)*(1.-smoothstep(0.,.06,coast.a));
  // Use the undistorted footprint for filtering. Only evaluate the
  // pinned patch inside the measured crossing, never on dry terrain.
  vec2 beadDx=dFdx(pos.xz),beadDy=dFdy(pos.xz);
  float pixel=max(fwidth(pos.x),fwidth(pos.z));
  float footprint=0.;
  if(showSurface && lip>.06 && depth<.004 && pos.y>0.)footprint=rimFootprint(pos.xz,geometric,pixel);
  if(footprint>0.){
    float pocket=smoothstep(.34,.68,strand.r+.12*(pore-.5));
    // Let thin pockets break through the margins before the centre.
    // The sand and the individual bubbles vary the edge, never its reach.
    // The last film holds together in wet hollows. Exposed ridges
    // open gaps along the crossing while nearby pockets still carry air.
    float pinning=smoothstep(.31,.67,.48*pocket+.32*pore+.20*strand.b);
    vec4 bead=textureGrad(shoreBubbles,vec3(bubbleUV(pos.xz),${bubbleLayer}.),
                          bubbleTurn*beadDx*5.,bubbleTurn*beadDy*5.);
    // Use the decaying surface water, independent of camera angle and
    // of the retreat mask that switches off when the bed runs dry.
    float drainage=capDrain(bead,front.r,pinning);
    float supply=min(.63,lip)+.39*(pocket-.5)+.13*(strand.g-.33)-.46*(1.-footprint);
    float rim=smoothstep(.31,.62,supply+.29*(grain-.5)+.22*(strand.b-.5)-.32*drainage);
    // Air drains from the gaps first. A shared threshold per dome lets
    // one bubble burst while its neighbours still hold their shape.
    // Break the band into centimetre-scale pockets even at full reach.
    // Wider openings in the stationary web drain first. The low alpha
    // between neighbouring domes keeps a bright patch from filling in.
    float pocketAir=min(.57,supply)+.31*(strand.g-.36)+.18*(pinning-.62);
    float group=smoothstep(.34,.53,pocketAir+.68*(bead.a-.52)-.49*drainage);
    float edge=smoothstep(0.,.5,footprint)*smoothstep(.06,.18,lip)*smoothstep(.0,.012,pos.y)*(1.-smoothstep(.0,.004,depth));
    float intact=group*edge;
    // Curved walls scatter light, while the larger windows transmit sand.
    // The tilted film catches the same sun and reflected sky as wet sand.
    float height=intact*(.52+.48*rim)*(1.-.54*drainage);
    bead=viewedBubble(bead,v,height*(1.-smoothstep(.0025,.009,pixel)));
    vec2 tilt=domeSlope(bead);
    n=normalize(mix(n,geometric,.68*intact)+vec3(tilt.x,0.,tilt.y)*(.94*height));
    rough=mix(rough,.155,intact);
    film=max(film,.74*intact);
    float fine=rim*(.08+.19*strand.g);
    float coverage=max(fine,bubbleWall(bead)*(.75+.25*rim))*intact;
    // Only the surviving walls shade the grain inside a thin dome.
    base=mix(base*(1.-.18*coverage),vec3(.74,.81,.79),coverage);
  }
  ao=(1.-coast.b*.76)*(1.-soil*.3)*(1.-.09*micro-.17*print.r);
  float soleMask=max(soleShade(pos,soles.xy,heels[0]),soleShade(pos,soles.zw,heels[1]));
  ao*=1.-forest*.38*micro;
  occ=1.-soil*.14;
  spec=mix(.028,.021,pooling);
  #ifdef CLIFF
   // Project the same two clean areas of the reef scan as the fallen
   // blocks. Use the geological normal so the projections also meet on
   // the shoulders and ledges. XZ alone would stretch down the face.
   vec3 wall=geometric*geometric;
   wall*=wall;
   wall/=dot(wall,vec3(1.));
   vec2 strike=vec2(.31*pos.x+.73*pos.z,pos.y+.14*pos.z-.08*pos.x);
   vec2 seam=texture2D(grit,strike*vec2(.084,.37)+.15*macro).ra-.5;
   float stone=smoothstep(.03,.82,-tint.b+.18*seam.x);
   vec3 axis=1.42*pos+vec3(.24*pos.y,.18*pos.z-.15*pos.x,-.21*pos.y)+.21*seam.xyx;
   vec3 crop=abs(fract(.5*axis)-.5)*.444;
   vec2 face=vec2(.372,.156)+crop.zy;
   vec2 shelf=vec2(.362,.653)+crop.xz;
   vec2 side=vec2(.372,.156)+crop.xy;
   vec3 scan=wall.x*texture2D(albedo,face).rgb+wall.y*texture2D(albedo,shelf).rgb+
             wall.z*texture2D(albedo,side).rgb;
   float relief=dot(wall,vec3(texture2D(normalTex,face).a,texture2D(normalTex,shelf).a,
                              texture2D(normalTex,side).a));
   float crack=1.-smoothstep(.2,.53,relief+.29*seam.x);
   float rust=smoothstep(.025,.27,seam.x+.21*seam.y);
   float wash=1.-smoothstep(.015,.62,pos.y-bankLevel-.34*seam.y-.18*crack);
   float moss=smoothstep(.57,.92,geometric.y+.66*seam.y)*crack*(1.-wash);
   vec3 rock=mix(vec3(.56,.53,.45),vec3(.32,.267,.196),rust);
   rock=mix(rock,linearize(scan),.39)*(.77+.42*relief+.55*seam.x);
   rock=mix(rock,vec3(.046,.068,.019),.65*moss);
   // The upper bluff sits beyond tidal reach. Carry water from the
   // same terrain catchment over its ledges and down exposed cracks.
   float rainCoat=max(rainPool,rainRun);
   float drainingWall=throughfall*crack*(1.-wall.y)*(.68+.26*sin(70.*pos.y+9.*t+5.*seam.y));
   rainCoat=max(rainCoat,drainingWall);
   float dampWall=max(wash,max(rainCoat,.57*throughfall+.26*siteRain.z));
   base=mix(base,rock*mix(vec3(1.),vec3(.31,.37,.46),dampWall),stone);
   vec3 gritSlope=surfaceSlope(geometric,.008*relief+.018*seam.x-.011*crack);
   n=normalize(mix(n,normalize(geometric-gritSlope*(1.-.64*rainCoat)),stone*(1.-rainPool)));
   rough=mix(rough,mix(.78+.1*moss-.52*wash,.16,rainCoat),stone);
   wet=mix(wet,.16+.21*crack+.61*dampWall,stone);
   ao=mix(ao,1.-.48*crack,stone);
   occ=mix(occ,1.,stone);
   film=mix(film,max(wash,rainCoat)*(1.-subsurface),stone);
  #endif
`
