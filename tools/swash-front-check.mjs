import assert from 'node:assert/strict'
import { readProfiles } from './gpu-profile.mjs'
import { bubblePatchGLSL, filmBlendGLSL } from '../src/foam-relief.js'
import { lipLift, lipLiftGLSL, swashFrontGLSL } from '../src/swash-front.js'
import { filmShadeGLSL, shoreRayGLSL } from '../src/shore-light.js'

export async function checkSwashFront(page) {
  // One sample per millimetre along a 15% gradient. Rotate the beach
  // and flip screen Y independently to test the derivative convention.
  const shader = `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    ${swashFrontGLSL}
    ${lipLiftGLSL}
    ${bubblePatchGLSL}
    ${filmBlendGLSL}
    ${shoreRayGLSL}
    ${filmShadeGLSL}
    void main(){
      uint i=gl_GlobalInvocationID.x;
      uint k=gl_GlobalInvocationID.y;
      float h=(float(i)+.5)*.00015;
      vec3 dx=vec3(.001,0.,.00015),dy=vec3(0.,.001,0.);
      vec2 v=vec2(-.6,0.);
      if(k==1)dy=-dy;
      if(k==2){dx=dx.yxz;dy=dy.yxz;v=v.yx;}
      if(k==3)v=-v;
      if(k==4)v=v.yx;
      if(k==5)v=vec2(.0);
      if(k==6)dx.z=0.;
      if(k==7)dx*=200.; // A pixel spans more than the entire widened shoulder.
      // Weak current at a coarse shoreline, rising or draining.
      if(k==10||k==11)v=vec2(-.04,0.);
      float rise=k==10?.09:(k==11?-.09:0.);
      float inflow;
      vec4 toe=swashFront(dx,dy,h,k==8?0.:h,v,rise,k==9?0.:1.,.5,0.,0.,inflow);
      vec4 value=k==2?toe.yxzw:toe;
      if(k==12)value=vec4(swashFoam(toe.zw,.25,.0,.0),
                          swashFoam(toe.zw,.65,1.,.0),
                          swashFoam(toe.zw,.65,1.,1.),
                          swashFoam(vec2(.0),.65,1.,1.));
      if(k==13){
        vec2 p=vec2(.001*float(i),.01);
        value=vec4(swashBead(p,.0,.001),swashBead(p,.18,.001));
      }
      if(k==14){
        float m=(float(i)+.5)*.001;
        value=vec4(poolMargin(m*.15,.15,m*.22,0.,0.),
                   poolMargin(.12,0.,m,1.,0.),
                   poolMargin(.12,0.,m,1.,1.),
                   poolMargin(.003,0.,m,0.,1.));
      }
      if(k==15){
        // Traverse a window and its wall on a breaking and a spent sheet.
        float rank=5.*float(i)/127.-2.5;
        value=vec4(perforatedFilm(.76,rank,.009),perforatedFilm(.24,rank,.009));
      }
      if(k==16){
        // Dry ground and clear water stay clear even at a strong knot.
        value=vec4(filmPacking(.0,.03,0.,0.,0.,0.,0.),filmPacking(.9,.0,1.,1.,1.,1.,1.),
                   perforatedFilm(0.,2.5,.009));
      }
      if(k==17){
        // Holding the tracer fixed, vary the water column, then the impact.
        float f=float(i)/127.;
        value=vec4(filmPacking(.16,.04*f,0.,0.,0.,0.,0.),filmPacking(.16,.04,f,0.,0.,0.,0.),
                   filmPacking(.16,.04,0.,.72,f,0.,0.),filmPacking(.16,.04,0.,0.,0.,0.,0.));
      }
      if(k==18){
        // One rising face crosses foam on a return current. Reverse
        // both vectors together, then follow the wave at its own speed.
        float rise=float(i)*.001;
        vec2 slope=vec2(-.2,0.);
        value=vec4(filmExposure(1.,rise,slope,v),
                   filmExposure(1.,rise,-slope,-v),
                   filmExposure(1.,rise,slope,vec2(rise/.2,0.)),
                   filmExposure(1.,-rise,slope,v));
      }
      if(k==19){
        // Only the millimetre caps are unresolved at 9 mm per pixel.
        float pixel=.08*float(i)/127.;
        value=vec4(perforatedFilm(.36,-1.4,pixel),perforatedFilm(.36,1.4,pixel));
      }
      if(k==20){
        // At the same point on the lip, change the feeding depth,
        // then slow, reverse or stop the current with the tip held.
        dx.z=.000002*float(i);
        swashFront(dx,dy,.003,.003,v,0.,1.,.5,0.,0.,value.x);
        swashFront(dx,dy,.003,.003,.5*v,0.,1.,.5,0.,0.,value.y);
        swashFront(dx,dy,.003,.003,-v,0.,1.,.5,1.,0.,value.z);
        swashFront(dx,dy,.003,.003,vec2(0.),0.,1.,.5,1.,0.,value.w);
      }
      if(k==21){
        // A resolved cap with radius 7 mm, viewed down its diameter.
        float u=(float(i)-64.)*.01;
        vec4 bead=vec4(.5+.5*u,.5,.5*(1.-u*u),.6);
        vec4 seen=viewedBubble(bead,normalize(vec3(.91,1.,-.41)),1.);
        vec4 top=viewedBubble(bead,vec3(0.,1.,0.),1.);
        vec4 far=viewedBubble(bead,vec3(1.,0.,0.),0.);
        value=vec4(seen.rg*2.-1.,seen.b,length(top-bead)+length(far-bead));
      }
      if(k==22){
        // Sweep from wet to dry. A cap drains as a unit even though
        // the shoulder is lower than the centre. Keep hollow beads longer.
        float film=1.-float(i)/127.;
        vec4 wide=vec4(.5,.5,.25,.6);
        vec4 edge=vec4(.9,.5,.09,.6);
        vec4 small=vec4(.5,.5,.08,.6);
        value=vec4(capDrain(wide,film,0.),capDrain(edge,film,0.),
                   capDrain(small,film,0.),capDrain(wide,film,1.));
      }
      if(k==23 || k==24){
        vec2 current=vec2(.002*float(i),0.);
        vec2 deeper=vec2(.10,0.);
        if(k==23)value=vec4(returnPull(current,deeper,-.015,.006,.06),
                            returnPull(-current,deeper,-.015,.006,.06),
                            returnPull(current,deeper,.015,.006,.06),
                            returnPull(-current.yx,-deeper.yx,-.015,.006,.06));
        else value=vec4(returnPull(current,deeper,-.015,.006,0.),
                        returnPull(current,deeper,-.015,.0,.06),
                        returnPull(current,deeper,-.015,.03,.06),
                        returnPull(current,deeper.yx,-.015,.006,.06));
      }
      if(k==25){
        float phase=float(i)/127.;
        vec4 a=vec4(.1,.4,.25,.7);
        vec4 b=vec4(.9,.6,.75,.7);
        vec4 gone=vec4(b.xyz,.04);
        value=vec4(filmGain(phase,vec2(0.)),filmGain(phase,vec2(.1)),
                   exposedCap(a,b,phase,0.).b,exposedCap(a,gone,phase,0.).b);
      }
      if(k==26){
        float bias=mix(-.31,.47,float(i)/127.);
        value=vec4(meanFilm(bias,0.),meanFilm(bias,.33));
      }
      if(k==27){
        float d=float(i)*.001;
        value=vec4(lipLift(d,.25,.11,0.),lipLift(d,.0,.11,0.),
                   lipLift(d,.25,-.11,0.),lipLift(d,.25,.0,0.));
      }
      if(k==28){
        float d=float(i)*.001;
        // Moving the sun from east to west has to reverse the sampled
        // offset. A crest adds its air path even at the waterline.
        vec3 sun=vec3(.6,.8,0.);
        value=vec4(shoreRay(sun,d,.0).x,shoreRay(sun,d,.012).x,
                   shoreRay(vec3(-.6,.8,0.),d,.012).x,shoreRay(sun,d,.012).y);
      }
      if(k==29){
        float f=float(i)/127.;
        vec2 openCell=perforatedFilm(.48,-1.5,.003);
        vec2 wall=perforatedFilm(.48,1.5,.003);
        value=vec4(filmTransmission(openCell,1.,.48,0.,f,.8),
                   filmTransmission(wall,1.,.48,0.,f,.8),
                   filmTransmission(wall,1.,.48,.8,f,.8),
                   filmTransmission(wall,1.,.48,.8,f,0.));
      }
      if(k==30){
        // Continue the profile another 128 mm, beyond the rear shoulder.
        float d=h+128.*.00015;
        value=swashFront(dx,dy,d,d,v,0.,1.,.5,0.,0.,inflow);
      }
      if(k==31 || k==32){
        float f=float(i)/127.;
        vec3 light=vec3(.6,.8,0.);
        vec2 slope=vec2(.35,0.);
        float height=.006*f;
        if(k==31)value=vec4(filmShade(f,height,slope,light,1.,0.),
                            filmShade(f,height,-slope,light,1.,0.),
                            filmShade(f,height,slope,light,1.,1.),
                            filmShade(f,height,slope,light,.5,0.));
        else value=vec4(filmShade(f,height,slope,light,0.,0.),
                        filmShade(f,height,slope,-light,1.,0.),
                        filmShade(0.,0.,slope,light,1.,0.),0.);
      }
      if(k==33){
        // Sample a 10 cm edge across a curved pool bank. One endpoint
        // is dry. Move the camera origin and rotate the edge by 90°.
        float f=float(i)/127.;
        float d=mix(-.004,.018,f);
        float slope=.14+.16*f;
        vec2 a=vec2(d,mix(-3.*.14,-2.9*.30,f));
        vec2 b=vec2(d,mix(8.*.14,8.1*.30,f));
        value=vec4(bankCoverage(a,vec2(-3.+.1*f,0.),vec2(slope,0.),.1,.0,.5),
                   bankCoverage(b,vec2(0.,8.+.1*f),vec2(0.,slope),.1,.0,.5),
                   bankCoverage(vec2(.12,0.),vec2(0.),vec2(0.),.01*f,.0,.5),
                   bankCoverage(vec2(.04*f,0.),vec2(0.),vec2(.7,0.),.1,.0,.5));
      }
      if(k==34){
        // The visible bed cuts through a bright reflection before the
        // interpolated water depth reaches zero. No one-pixel step.
        float gap=.032*float(i)/127.;
        float bank=bankCoverage(vec2(.02,0.),vec2(0.),vec2(.64,0.),gap,.0,.5);
        // A sparse offshore triangle can span a dry ridge and deep water.
        float inlet=bankCoverage(vec2(-.5,0.),vec2(0.),vec2(0.),.1,2.*gap,.5);
        value=vec4(bank,inlet,0.,0.);
      }
      if(k==35){
        // Reverse the current on a packed lip, then drain it without
        // any new supply. The outer profile should survive the turn.
        float lip=1.-float(i)/127.;
        float paused=swashFront(dx,dy,.009,.009,vec2(0.),0.,1.,.5,0.,lip,inflow).z;
        float ebb=swashFront(dx,dy,.009,.009,-v,-.05,1.,.5,0.,lip,inflow).z;
        value=vec4(paused,ebb,lipLift(.02,.0,-.05,lip),filmPacking(.0,.02,0.,0.,0.,lipLayers(lip,0.),0.));
      }
      if(k==36){
        float drawn=float(i)/127.;
        float shoulder=lipLayers(.28,drawn);
        value=vec4(lipLayers(.72,drawn),shoulder,lipLayers(.11,drawn),lipLayers(0.,drawn));
      }
      if(k==37){
        // Follow a thin strand down to the last visible byte. Check
        // the wall and the opening on either side of the same pattern.
        float lip=float(i)/255.;
        float tail=threadPacking(lip,.8);
        float load=filmPacking(0.,.03,0.,0.,0.,0.,tail);
        value=vec4(load,threadPacking(lip,0.),perforatedFilm(load,1.2,.006).x,
                   perforatedFilm(load,-1.2,.006).x);
      }
      if(k==38){
        // Sweep a pressure pulse across clear water, a trace of air,
        // and the same face after a real break has supplied bubbles.
        float pulse=float(i)/127.;
        float clear=filmPacking(0.,.065,pulse,0.,0.,0.,0.);
        float trace=filmPacking(.004,.065,pulse,0.,0.,0.,0.);
        float roll=filmPacking(.16,.065,pulse,0.,0.,0.,0.);
        value=vec4(clear,trace,roll,perforatedFilm(clear,2.7,.003).x);
      }
      if(k==39){
        // The same stretched patch in the return channel can bridge
        // small gaps, but even a thick centre keeps a clear window.
        float tail=threadPacking(float(i)/255.,.8);
        float load=filmPacking(0.,.09,0.,0.,0.,0.,tail);
        value=vec4(load,tail,perforatedFilm(load,1.2,.006).x,perforatedFilm(load,-1.8,.006).x);
      }
      if(k==40){
        float d=float(i)*.001;
        value=vec4(packedLift(d,.65),lipLift(d,.0,-.11,.65),
                   lipLift(d,.25,.11,.65),packedLift(d,0.));
      }
      if(k==41){
        // Cross a 12 mm dome, then resolve the same cap from farther away.
        float u=float(i)/127.;
        vec4 bead=vec4(.5+.5*u,.5,.003*(1.-u*u)/.007,.6);
        value=vec4(bubbleSection(bead,.0015),bubbleSection(bead,.008));
      }
      if(k==42){
        float rim=float(i)/127.;
        vec2 full=capOpacity(.72,rim,1.,0.);
        vec2 clear=capOpacity(.72,rim,1.,1.);
        value=vec4(mix(full.x,1.,full.y),mix(clear.x,1.,clear.y),capOpacity(.72,rim,0.,0.));
      }
      if(k==43){
        // The same transparent cap sits above clear water, a single
        // thread or multiple layers. Empty channels must stay clear.
        float air=float(i)/127.;
        float backing=foamBacking(air,0.,1.);
        value=vec4(capOpacity(1.,0.,1.,1.-backing).x,foamBacking(air,1.,0.),
                   foamBacking(0.,air,1.),foamBacking(air,0.,.1));
      }
      if(k==44){
        float x=float(i)/127.;
        vec4 bead=vec4(x,.5,.82,.78);
        vec3 view=vec3(.6,.8,0.),sun=vec3(0.,1.,0.);
        vec2 slope=domeSlope(bead);
        float side=dot(slope,sun.xz),facing=dot(slope,view.xz);
        value=vec4(bubbleGroup(x,x,.9),bubbleGroup(x,.1,.9),
                   capShoulder(bead.b,side,facing,0.,.001,1.,0.),
                   capShoulder(bead.b,side,facing,0.,.04,1.,1.));
      }
      if(k==45){
        // The deepest window closes inside the stacked lip, then
        // reopens at the same material coordinate as the layer drains.
        float rank=6.*float(i)/127.-3.;
        value=vec4(perforatedFilm(.99,rank,.003),perforatedFilm(.84,rank,.003));
      }
      if(k==46){
        float t=float(i)/127.;
        vec2 d=vec2(.0625,0.);
        value=vec4(rankGain(t,d),rankGain(t,d+vec2(1.,-2.)),
                   rankGain(t,vec2(1.,-2.)),drainageRank(.7,.7,t,vec4(0.,0.,1.,-2.)));
      }
      if(k==52){
        // Sweep the local tracer across a web, its opening and a rock.
        float air=float(i)/127.;
        value=vec4(currentFoam(.4,1.,air,1.,1.,1.,0.,0.,0.,0.).x,
                   currentFoam(.4,1.,air,1.,0.,1.,0.,0.,0.,0.).x,
                   currentFoam(0.,1.,air,1.,0.,0.,0.,1.,0.,0.));
      }
      if(k==53){
        float web=float(i)/127.;
        value=vec4(currentFoam(.4,1.,1.,1.,web,0.,0.,0.,0.,0.).x,
                   currentFoam(.4,1.,1.,1.,web,1.,1.,0.,0.,0.).x,
                   currentFoam(0.,1.,1.,0.,web,1.,0.,1.,0.,0.));
      }
      if(k==54){
        // The current's strand crosses a real opening in the draining
        // film, then its clear centre crosses the surviving wall.
        float w=float(i)/127.;
        float supply=filmPacking(.26,.04,0.,0.,0.,0.,0.);
        float gap=perforatedFilm(supply,-1.,.002).x;
        float wall=perforatedFilm(supply,1.,.002).x;
        value=vec4(currentFoam(.4,1.,.26,1.,1.,1.,0.,0.,gap,w).x,
                   currentFoam(.4,1.,.26,1.,0.,1.,0.,0.,wall,w).x,
                   currentFoam(.4,1.,.26,1.,1.,1.,0.,.9,gap,w));
      }
      if(k==55){
        // Follow a broad cap from its centre to its shoulder. Adjacent
        // fine bubbles and a sheltered cap should outlast it.
        float air=.064*float(i)/127.;
        vec4 broad=vec4(.5,.5,.4,.74);
        vec4 shoulder=vec4(.9,.5,.144,.74);
        vec4 fine=vec4(.5,.5,.08,.74);
        value=vec4(heldPocket(broad,air,0.,0.).y,heldPocket(shoulder,air,0.,0.).y,
                   heldPocket(fine,air,0.,0.).y,heldPocket(broad,air,1.,0.).y);
      }
      if(k==56){
        // Sample both ends of the draining interval across the mip chain.
        float lod=3.75*float(i)/127.;
        vec4 cap=vec4(.5,.5,.08,.83);
        value=vec4(heldPocket(cap,.052,1.,lod),heldPocket(cap,.002,1.,lod));
      }
      if(k==57){
        // A hole opens over a pressurised cell on the lee of a raised wall.
        // Neither the projected shadow nor the surface may fill that hole.
        float load=float(i)/127.;
        vec2 slope=vec2(.42,0.);
        vec3 light=vec3(.6,.8,0.);
        value=vec4(filmTransmission(vec2(0.),1.,load,load,1.,light.y),
                   filmShade(0.,.008*load,slope,light,1.,1.),
                   filmShade(0.,.008*load,slope,light,1.,0.),
                   filmTransmission(vec2(1.),1.,1.,1.,1.,light.y));
      }
      if(k==58){
        // Pull a strand away from the root without changing its footprint.
        // A fresh collision at the same depth can support the stack again.
        float drawn=float(i)/127.;
        float body=shadowStack(.025,.32,0.,drawn,0.);
        float fresh=shadowStack(.025,.32,0.,drawn,1.);
        float lift=shadowLift(.025,.35,.6,0.,body);
        vec2 wall=perforatedFilm(.6,1.,.005);
        value=vec4(shoreRay(vec3(.6,.8,0.),.025,lift).x,
                   filmTransmission(wall,body,.6,0.,1.,.8),
                   filmTransmission(wall,fresh,.6,0.,1.,.8),
                   shadowStack(.025,.32,1.,drawn,0.));
      }
      if(k==59){
        // Drain the carrier beneath a fixed wall and a thinner edge.
        float column=.032*float(i)/127.;
        float body=shadowStack(column,.25,0.,0.,0.);
        value=vec4(body,filmTransmission(vec2(1.),body,.6,0.,1.,.8),
                   filmTransmission(vec2(1.,0.),body,.6,0.,1.,.8),
                   shadowStack(column,0.,0.,0.,1.));
      }
      if(k==60){
        // A 4 mm sightline to the sand over a retreating sheet. Put
        // water and foam in separate channels to measure both weights.
        float sheet=bankCoverage(vec2(.0028,0.),vec2(0.),vec2(0.),.004,0.,.5);
        float wall=seatedWall(float(i)/127.,.004,1.,sheet);
        vec3 layers=wallOverSheet(vec3(1,0,0),vec3(0,1,0),vec3(0,0,1),sheet,wall);
        value=vec4(layers,seatedWall(1.,.004,0.,0.));
      }
      if(k==61){
        // Follow a rising 8 cm face over an old film, then renew the
        // same air with a roller. A raft travelling with the wave stays up.
        vec2 pulse=vec2(0.,.16*float(i)/127.),slope=vec2(.09,0.);
        float face=advancingFace(.08,slope,pulse);
        float exposed=filmExposure(face,pulse.y,slope,vec2(0.));
        vec2 old=casterFilm(vec2(.3,0.),vec2(0.),vec2(0.),0.,.08,exposed,0.);
        vec2 raft=casterFilm(vec2(0.),vec2(.9,.7),vec2(0.),0.,.08,exposed,0.);
        vec2 impact=casterFilm(vec2(.3,1.),vec2(0.),vec2(0.),0.,.08,exposed,1.);
        value=vec4(filmTransmission(perforatedFilm(old.x,1.,.0087),old.y,old.x,0.,1.,.8),
                   raft.x,impact.x,filmExposure(face,pulse.y,slope,vec2(-pulse.y/.09,0.)));
      }
      if(k==62){
        float pull=float(i)/127.;
        value=vec4(filmSurvival(.3,0.,pull,0.,1.,.5),filmSurvival(.3,1.,pull,0.,1.,.5),
                   filmSurvival(.3,0.,pull,0.,0.,.5),floatingLip(0.,.35*pull));
      }
      if(k==63){
        // Move the sun across a packed lip with a fixed amount of sky.
        // Leave the last contact bright enough to read even in full shade.
        float turn=2.*float(i)/127.-1.;
        vec2 slope=foamFacet(1.,turn,.36,1.,1.);
        value=vec4(slope,lipLight(slope,1.,1.,0.,turn));
      }
      if(k==64){
        // Rotate a transparent cap through the reflected sun behind a
        // rock and in open light. No flash may close a sheltered window.
        float flash=float(i)/127.;
        value=vec4(capScreen(.06,1.,flash,0.),capScreen(.06,1.,flash,1.));
      }
      if(k==65){
        float air=float(i)/127.;
        vec2 hollow=stackedCaps(vec2(.08,.58),vec2(air));
        vec2 crest=stackedCaps(vec2(.8,1.27),vec2(air));
        value=vec4(hollow,crest);
      }
      if(k==66){
        // Repeat across an angle seam and a foreshortened camera axis.
        // Only distortion of the material itself should lose detail.
        float shear=4.*float(i)/127.;
        vec2 a=vec2(.001,0.),b=vec2(.0004,.003);
        vec2 u=5.*bubbleTurn*a,w=5.*bubbleTurn*b;
        vec2 tilted=w+3.*shear*u;
        value=vec4(capCoherence(a,b,u,w),capCoherence(a,b,u+vec2(1,-1),w),
                   capCoherence(a,b,u,tilted),capCoherence(a,b,-u,w));
      }
      if(k==51){
        // Drain the same bubble in exposed and sheltered positions.
        float supply=float(i)/127.;
        vec4 bead=vec4(.5,.5,.7,.46);
        value=vec4(heldPocket(bead,supply,0.,0.),heldPocket(bead,supply,1.,0.));
      }
      if(k==50){
        // At fixed lighting, only resolved large domes darken above a
        // stack. Catch a highlight and the hollow should brighten again.
        float group=float(i)/127.;
        value=vec4(capShoulder(.82,0.,.9,0.,.001,1.,group),
                   capShoulder(.82,0.,.9,1.,.001,1.,group),
                   capShoulder(.02,0.,.9,0.,.001,1.,group),
                   capShoulder(.82,0.,.9,0.,.04,1.,group));
      }
      if(k>=47 && k<50){
        // Independent reference for a drifting film, a transported film
        // and the overlap. Cross both drift resets while the paths exchange.
        float phase=float(i)/127.,rate=float(i)/32.,clock=2.7+phase;
        float beach=k==47?0.:(k==48?1.:.2+.6*phase);
        vec2 p=vec2(.013*float(i%16),.017*float(i/16)),travel=vec2(.11,-.07);
        vec4 paths=vec4(.027,-.063,-.047,.086);
        float u=fract(rate),v=fract(u+.5);
        vec2 drift=mix(swashBead(p-travel*(u-.5),clock,.001),
                       swashBead(p-travel*(v-.5)+vec2(.34,.7),clock,.001),abs(2.*u-1.));
        vec2 carried=mix(swashBead(p-paths.xy,clock,.001),swashBead(p-paths.zw,clock,.001),phase);
        value=vec4(mix(drift,carried,beach),filmBeads(p,travel,rate,clock,.001,paths,phase,beach));
      }
      if(k==67){
        // A surviving wall on an 8 mm sheet. Sweep the advancing rim
        // from empty to packed, without losing the wall underneath it.
        float rim=float(i)/127.;
        float sheet=bankCoverage(vec2(.008,0.),vec2(0.),vec2(.13,0.),.0096,.008,.5);
        vec2 wall=seatedFoam(.78,rim,.0096,1.,sheet,1.,0.);
        vec2 hole=seatedFoam(0.,rim,.0096,1.,sheet,1.,0.);
        vec2 dry=seatedFoam(.78,rim,.0096,1.,sheet,0.,0.);
        vec2 channel=seatedFoam(.78,rim,.0096,0.,sheet,1.,0.);
        value=vec4(mix(wall.x,1.,wall.y),mix(hole.x,1.,hole.y),dry.x+dry.y,channel.x);
      }
      if(k==68){
        // Hold the integrated air column full while the top layer
        // closes its windows. Test an open gap alongside a junction.
        float load=float(i)/127.;
        vec2 gap=perforatedFilm(load,-1.5,.004);
        vec2 wall=perforatedFilm(load,1.4,.004);
        value=vec4(filmTransmission(gap,1.,load,0.,1.,.8),
                   filmTransmission(wall,1.,load,0.,1.,.8),
                   filmShade(wall.x,.006,vec2(0.),vec3(0.,1.,0.),1.,1.),
                   filmRange(vec2(8.+10.*load,0.)));
      }
      if(k==69){
        // Track an open gap as the old web goes under. Only the new
        // roller can cast a strong shadow across the same grain.
        float rise=.16*float(i)/127.;
        float impact=smoothstep(.10,.16,rise);
        vec2 slope=vec2(.09,0.);
        float exposure=filmExposure(advancingFace(.08,slope,vec2(.1,rise)),rise,slope,vec2(0.));
        vec2 old=casterFilm(vec2(.3,0.),vec2(0.),vec2(0.),0.,.08,exposure,0.);
        vec2 next=casterFilm(vec2(.3,impact),vec2(0.),vec2(0.),0.,.08,exposure,impact);
        vec2 gap=perforatedFilm(old.x,-1.5,.004);
        vec2 lip=perforatedFilm(next.x,1.,.004);
        value=vec4(filmTransmission(gap,old.y,old.x,0.,1.,.6),
                   filmTransmission(lip,next.y,next.x,impact,1.,.6),
                   filmShade(lip.x,.025,slope,vec3(.8,.6,0.),1.,1.),
                   filmShade(lip.x,.025,slope,vec3(.8,.6,0.),0.,1.));
      }
      samples[128*k+i]=value;
    }`
  const rows = await readProfiles(page, shader, 70)
  for (let i = 0; i < 128; i++) {
    const [clear, renewed, local, sheltered] = rows[69].slice(i * 4, i * 4 + 4)
    assert(clear === 1 && sheltered === 0, 'a gap or shaded lip received extra extinction')
    assert(renewed > .35 && local <= .11, 'fresh lip blocked too much light')
    if (i >= 75 && i <= 79) assert(renewed === 1 && local === 0, 'buried web still shaded the bed')
    if (i === 127) assert(renewed < .40 && local > 0, 'new roller lost its shadow')
    const [wall, gap, dry, channel] = rows[67].slice(i * 4, i * 4 + 4)
    const rim = i / 127
    assert(Math.abs(wall - Math.max(.78, rim)) < 1e-6 && Math.abs(gap - rim) < 1e-6)
    assert(dry === 0 && channel === rows[67][3] && channel > 0 && channel < .1)
    const [hole, light, shade, range] = rows[68].slice(i * 4, i * 4 + 4)
    assert(hole >= light && shade <= .051)
    if (i) assert(light <= rows[68][i * 4 - 3] && range <= rows[68][i * 4 - 1])
    if (i <= 63) assert(hole === 1 && light > .88, 'thin foam blacked out the bed')
    if (i >= 120) assert(light < .49 && light > .47 && range === 0)
    if (i <= 25) assert(range === 1)
  }
  for (let i = 0; i < 128; i++) {
    const [round, wrapped, shear, flipped] = rows[66].slice(4 * i, 4 * i + 4)
    assert(round === 1 && wrapped === 1 && flipped === 0)
    if (i) assert(shear <= rows[66][4 * i - 2] + 1e-6)
  }
  assert(rows[66][2] === 1 && rows[66].at(-2) === 0)
  for (let i = 0; i < 128; i++) {
    const [sky, sun, footSky, footSun] = rows[63].slice(4 * i, 4 * i + 4)
    assert(sky === rows[63][0] && footSky === rows[63][2] && sky > .88 && footSky > .82)
    assert(sun > .48 && footSun > .3)
    const [shade, hole, lit, window] = rows[64].slice(4 * i, 4 * i + 4)
    assert(shade === rows[64][0] && shade < .12 && hole === 1 && lit >= shade && window <= 1)
    const [wall, trough, ridge, peak] = rows[65].slice(4 * i, 4 * i + 4)
    assert(wall <= ridge && trough <= 1 && peak >= 1)
    if (i) {
      assert(sun >= rows[63][4 * i - 3] && footSun >= rows[63][4 * i - 1])
      assert(lit >= rows[64][4 * i - 2] && window <= rows[64][4 * i - 1])
      assert(wall > rows[65][4 * i - 4] && peak - trough < rows[65][4 * i - 1] - rows[65][4 * i - 3])
    }
  }
  assert(rows[63].at(-1) > rows[63][3] + .4 && rows[63].at(-3) > 1)
  assert(rows[64].at(-2) > .75 && rows[64].at(-1) < .2)
  assert(rows[65].slice(-4).every(x => Math.abs(1 - x) < 1e-6))
  for (let i = 0; i < 128; i++) {
    const [bed, water, wall, clipped] = rows[60].slice(4 * i, 4 * i + 4)
    const expected = (i / 127) * (3 / 7) ** 2 * (3 - 2 * 3 / 7)
    assert(Math.abs(wall - expected) < 1e-6, 'floating foam faded into the bed twice')
    assert(Math.abs(bed + water + wall - 1) < 1e-6 && water > 0 && water < .012 && clipped === 0)
    const [sun, raft, impact, riding] = rows[61].slice(4 * i, 4 * i + 4)
    assert(impact > .98 && riding === 1)
    const [loose, root, distant, lip] = rows[62].slice(4 * i, 4 * i + 4)
    assert(root === 1 && distant === 1)
    if (i) {
      assert(sun >= rows[61][4 * i - 4] && raft <= rows[61][4 * i - 3])
      assert(loose <= rows[62][4 * i - 4] && lip <= rows[62][4 * i - 1])
    }
  }
  // A single exposed web should transmit most of the sun before burial.
  assert(rows[61][0] > .88 && rows[61][0] < .92 && rows[61][1] > .4)
  assert(rows[61].at(-4) === 1 && rows[61].at(-3) === 0, 'buried film still shadows the sand')
  assert(rows[62].at(-4) < .55 && rows[62].at(-1) === 0)
  for (let i = 0; i < rows[57].length; i += 4) {
    const [gap, sand, pool, lip] = rows[57].slice(i, i + 4)
    assert(gap === 1 && sand === 0 && pool === 0, 'open foam still casts a shadow')
    assert(lip > .36 && lip < .37, 'packed lip lost its shadow')
    const [offset, loose, renewed, root] = rows[58].slice(i, i + 4)
    assert(root === 1 && loose >= renewed && renewed === rows[58][2])
    const [body, crown, edge, clear] = rows[59].slice(i, i + 4)
    assert(clear === 0 && edge >= crown)
    if (i) {
      assert(offset <= rows[58][i - 4] && loose >= rows[58][i - 3])
      assert(body >= rows[59][i - 4] && crown <= rows[59][i - 3])
    }
  }
  // Measure release relative to the light initially blocked by the web.
  assert(rows[58].at(-4) < rows[58][0] - .005 && 1 - rows[58].at(-3) < .46 * (1 - rows[58][1]))
  assert(rows[59][2] > rows[59][1] && 1 - rows[59][1] < .41 * (1 - rows[59].at(-3)))
  for (const row of rows.slice(47, 50)) {
    assert(row.some((v, i) => i % 4 === 0 && v > .25), 'missing reference rims')
    assert(row.some((v, i) => i % 4 === 1 && v > .25), 'missing reference centres')
    for (let i = 0; i < row.length; i += 4) {
      assert(Math.abs(row[i] - row[i + 2]) < 1e-6, 'bubble rim changed')
      assert(Math.abs(row[i + 1] - row[i + 3]) < 1e-6, 'bubble centre changed')
    }
  }
  assert(rows[51].slice(0, 4).every(x => x === 0))
  assert(rows[51].slice(-4).every(x => x > 0))
  assert(rows[51].some((x, i, row) => i % 4 === 0 && row[i + 2] > x))
  const drainingCaps = rows[55]
  for (let i = 0; i < 128; i++) {
    const ends = rows[56].slice(4 * i, 4 * i + 4)
    assert(ends[0] > 0 && ends[1] > 0 && ends[2] === 0 && ends[3] === 0)
    assert.deepEqual(ends, rows[56].slice(0, 4))
    const caps = drainingCaps.slice(4 * i, 4 * i + 4)
    const [centre, shoulder, fine, sheltered] = caps
    assert(Math.abs(centre - shoulder) < 1e-6)
    if (i < 4) assert(caps.every(x => x === 0), 'residual foam in clear water')
    if (i) assert(caps.every((x, j) => x >= drainingCaps[4 * (i - 1) + j]), 'a draining cap reappeared')
    if (i === 53) assert(centre < .01 && fine > .12 && sheltered > .23)
    if (i === 127) assert(caps.every(x => x > .1), 'missing supplied cap')
  }
  const [freeStrand, freeOpening] = rows[52].slice(-4)
  for (let i = 0; i < 128; i++) {
    const [gap, wall, pile, pileHeight] = rows[54].slice(4 * i, 4 * i + 4)
    const w = i / 127
    assert(Math.abs(gap - (1 - w) * freeStrand) < 1e-6, 'second pattern filled a draining window at ' + w)
    assert(Math.abs(wall - ((1 - w) * freeOpening + w)) < 1e-6, 'moving water cut through a supported wall')
    assert(pile === pileHeight && Math.abs(pileHeight - .9) < 1e-6, 'wet rock pressure lost in the opening')
  }
  for (let i = 0; i < 128; i++) {
    const [strand, opening, against, relief] = rows[52].slice(4 * i, 4 * i + 4)
    assert(against === relief && against >= 0 && against <= 1)
    if (!i) assert(strand === opening && against === 0)
    if (i > 34) assert(strand > .8 && opening < .21 && against === 1)
    const [still, crest, noWater, dry] = rows[53].slice(4 * i, 4 * i + 4)
    assert(Math.abs(still - .4) < 1e-6 && crest === still && noWater === 0 && dry === 0)
    const held = rows[51].slice(4 * i, 4 * i + 4)
    assert(held[2] >= held[0] && held[3] >= held[1])
    if (i) assert(held.every((x, j) => x >= rows[51][4 * (i - 1) + j]))
    const [hollow, glint, tiny, distant] = rows[50].slice(4 * i, 4 * i + 4)
    assert(tiny === 1 && distant === 1)
    assert(hollow > 0.14 && glint > 1 && glint === rows[50][1])
    if (i) assert(hollow < rows[50][4 * (i - 1)])
    const [rank, wrapped, repeat, single] = rows[46].slice(4 * i, 4 * i + 4)
    const phase = i / 127, d2 = .0625 ** 2
    const expected = 1 / Math.sqrt(1 - 2 * phase * (1 - phase) * d2 / (d2 + .00195))
    assert(Math.abs(rank - expected) < 1e-5 && Math.abs(rank - wrapped) < 1e-6)
    assert.equal(repeat, 1)
    assert(Math.abs(single - 1.13) < 1e-5)
    const [lip, height, web] = rows[45].slice(4 * i, 4 * i + 4)
    assert(lip === 1 && height > .78)
    if (!i) assert(web === 0)
    const [core, margin, light, unresolved] = rows[44].slice(4 * i, 4 * i + 4)
    assert(margin === 0 && unresolved === 1)
    assert(light >= 0.669 && light <= 1.661)
    if (i < 30) assert(core === 0)
    if (i > 100) assert(core > 0.99)
    if (i) assert(core >= rows[44][4 * i - 4])
    const [opacity, gap, roll, thread] = rows[43].slice(4 * i, 4 * i + 4)
    assert(gap === 0 && thread === 0)
    assert(Math.abs(opacity - (.12 + .88 * roll)) < 1e-5)
    if (i < 20) assert(roll === 0)
    if (i > 72) assert(roll === 1)
    if (i) assert(opacity >= rows[43][4 * i - 4])
    if (i === 127) assert(rows[44][4 * 40 + 2] > light + 0.2)
    const [hole, edge, far] = rows[41].slice(4 * i, 4 * i + 4)
    assert(far === 0 && hole + edge <= 1.00001)
    if (!i) assert(hole === 1 && edge === 0)
    if (i) assert(hole <= rows[41][4 * i - 4])
    if (i === 127) assert(hole === 0 && edge === 1)
    const [filled, clear, sheet, rim] = rows[42].slice(4 * i, 4 * i + 4)
    assert(Math.abs(filled - Math.max(.72, i / 127)) < 1e-5)
    assert(Math.abs(clear - .12 * filled) < 1e-5)
    assert(Math.abs(sheet - .72) < 1e-5 && Math.abs(rim - i / 127) < 1e-5)
  }
  // A packed rim keeps its rounded profile through reversal.
  for (let i = 0; i < 128; i++) {
    const [held, falling, rising, empty] = rows[40].slice(4 * i, 4 * i + 4)
    assert(empty === 0 && falling === held && rising >= held)
    assert(Math.abs(held - lipLift(i * .001, 0, -.11, .65)) < 1e-6)
    if (i === 3) assert(held > .020)
    if (i === 9) assert(held > .0319 && held <= .032)
    if (i > 9) assert(held <= rows[40][4 * i - 4])
    if (i > 1 && i <= 8) {
      const prev = rows[40][4 * i - 4]
      assert(held > prev && held - prev < prev - rows[40][4 * i - 8])
    }
  }
  const arrival = rows[38]
  for (let i = 0; i < arrival.length; i += 4) {
    const [clear, trace, roll, fleck] = arrival.slice(i, i + 4)
    assert(clear === 0 && trace === 0 && fleck === 0)
    if (i) assert(roll >= arrival[i - 2])
  }
  assert(arrival.at(-2) > .95)
  const thread = rows[37]
  const channel = rows[39]
  assert(thread.slice(0, 4).every(v => v === 0))
  assert(channel.slice(0, 4).every(v => v === 0))
  for (let i = 4; i < thread.length; i += 4) {
    const [cover, fresh, wall, hole] = thread.slice(i, i + 4)
    assert(cover >= thread[i - 4] && cover < .7)
    assert(fresh === 0 && hole === 0)
    if (i >= 4 * 4) assert(wall > .95)
    const [root, loose, bank, gap] = channel.slice(i, i + 4)
    assert(root >= channel[i - 4] && root >= cover && loose === cover && root < .86)
    assert(bank >= wall && gap === 0)
  }
  assert(channel.at(-4) > .8)
  const stretched = rows[36]
  for (let i = 0; i < stretched.length; i += 4) {
    const [core, shoulder, end, bare] = stretched.slice(i, i + 4)
    assert(core > .99 && shoulder > end && end >= 0 && bare === 0)
    if (i) assert(shoulder <= stretched[i - 3] && end <= stretched[i - 2])
  }
  assert(stretched[1] > .94 && stretched.at(-3) < .16 && stretched.at(-2) < .02)
  const drainingLip = rows[35]
  assert(drainingLip[0] > .95 && drainingLip[3] > .99)
  assert(Math.abs(drainingLip[2] - .028) < 1e-6)
  assert(drainingLip.slice(-4).every(v => v === 0))
  for (let i = 0; i < drainingLip.length; i += 4) {
    assert.equal(drainingLip[i], drainingLip[i + 1])
    if (i) for (let j = 0; j < 4; j++) assert(drainingLip[i + j] <= drainingLip[i + j - 4])
  }
  const smooth = (v) => {
    const t = Math.max(0, Math.min(1, v))
    return t * t * (3 - 2 * t)
  }
  for (let i = 0; i < 128; i++) {
    const f = i / 127
    const [bank, turned, wall, steep] = rows[33].slice(4 * i, 4 * i + 4)
    const depth = -.004 + .014 * f + .008 * f * f
    assert(Math.abs(bank - smooth((depth - .0005) / .0145)) < .0001)
    assert(Math.abs(turned - bank) < .0001)
    assert(Math.abs(wall - smooth(.01 * f / .008)) < .00001)
    assert(Math.abs(steep - smooth((.04 * f - .0005) / .0315)) < .00001)
    assert(Math.abs(rows[34][4 * i] - smooth(.0195 / .0315) * smooth(f)) < .00001)
    assert(Math.abs(rows[34][4 * i + 1] - smooth((.064 * f - .02) / .04)) < .00001)
  }
  assert(rows[32].every((v) => v === 0))
  assert(rows[24].every((v) => v === 0))
  assert(rows[16].every((v) => v === 0))
  for (let i = 0; i < 128; i++) {
    const [lee, lit, projected, partial] = rows[31].slice(i * 4, i * 4 + 4)
    if (i === 0) assert(lee === 0 && lit === 0)
    else {
      assert(lee > lit && lit > 0 && lee <= 0.44)
      assert(projected > 0 && projected < lee && partial === lee * 0.5)
    }
    const [lip, dryAir, ebb, stall] = rows[27].slice(i * 4, i * 4 + 4)
    const [bed, raised, opposite, along] = rows[28].slice(i * 4, i * 4 + 4)
    assert(Math.abs(bed - i * .0006 / Math.sqrt(1.333 ** 2 - .36)) < 1e-6)
    assert(Math.abs(raised - bed - .009) < 1e-6 && raised === -opposite && along === 0)
    const [hole, litWall, packed, dark] = rows[29].slice(i * 4, i * 4 + 4)
    assert(hole === 1 && dark === 1)
    if (i === 0) assert(litWall === 1 && packed === 1)
    else assert(packed > 0 && packed < litWall && litWall < hole)
    assert(dryAir === 0 && ebb === 0 && stall === 0)
    assert(Math.abs(lip - lipLift(i * .001, .25, .11, 0)) < 1e-6)
    assert(lip >= 0 && lip <= 0.028001)
    if (!i || i >= 52) assert.equal(lip, 0)
    // A rounded outer face stands above the last few mm of liquid.
    if (i === 3) assert(lip > .020)
    if (i === 9) assert(lip > .0279)
    if (i > 1 && i <= 8) {
      const prev = rows[27][4 * i - 4]
      assert(lip > prev && lip - prev < prev - rows[27][4 * i - 8])
    }
    if (i > 9) assert(lip <= rows[27][4 * i - 4])
    if (i === 20) assert(Math.abs(lip - 0.018) < 1e-6)
    const [stillGain, movingGain, livePeak, afterPop] = rows[25].slice(i * 4, i * 4 + 4)
    assert.equal(stillGain, 1)
    if (i === 64) assert(movingGain > 1.41 && livePeak === 0.75 && afterPop === 0.25)
    if (i === 0 || i === 127) assert.equal(livePeak, i ? 0.75 : 0.25)
    const [sheet, edge, lowSheet, lowEdge] = rows[26].slice(i * 4, i * 4 + 4)
    assert(sheet > 0 && sheet < lowSheet && lowSheet < 1)
    assert(edge > 0 && edge < lowEdge && lowEdge < 1.33)
    if (i) assert(sheet >= rows[26][i * 4 - 4])
    const [wet, crown, drained, thin] = rows[15].slice(i * 4, i * 4 + 4)
    assert(wet >= drained && crown >= thin && wet >= crown && drained >= thin)
    if (i < 25) assert(wet === 0 && crown === 0)
    if (i === 64) assert(wet === 1 && crown > 0.3 && drained === 0)
    // The spent single layer retains its physical light transmission.
    if (i > 118) assert(Math.abs(thin - (0.44 + 0.56 * smooth((0.24 - 0.04) / (0.45 - 0.04)))) < 1e-5 && wet === 1)
    const [depth, impact, raft, spent] = rows[17].slice(i * 4, i * 4 + 4)
    assert(depth <= spent && spent <= impact && raft > spent)
    if (!i) assert(depth === 0 && impact === spent)
    if (i) for (let j = 0; j < 3; j++) assert(rows[17][4 * i + j] >= rows[17][4 * i + j - 4])
    if (i === 127) assert(impact > 0.9 && raft > 0.7)
    const [caught, reversed, riding, returnFlow] = rows[18].slice(i * 4, i * 4 + 4)
    assert.equal(caught, reversed)
    assert(riding === 1 && returnFlow === 1)
    if (i <= 12) assert.equal(caught, 1)
    if (i >= 95) assert.equal(caught, 0)
    if (i > 0) assert(caught <= rows[18][4 * i - 4])
    const [opening, hollow, wall, ridge] = rows[19].slice(i * 4, i * 4 + 4)
    // The partially drained layer transmits light even at a resolved wall.
    // At coarse resolution both ranks converge to the attenuated area coverage.
    const scatter = 0.44 + 0.56 * smooth((0.36 - 0.04) / (0.45 - 0.04))
    if (i <= 15) assert(opening === 0 && hollow === 0 && Math.abs(wall - scatter) < 1e-5 && ridge > 0.75)
    if (i >= 100) assert(Math.abs(opening - 0.36 * scatter) < 1e-5 && Math.abs(wall - opening) < 1e-5)
    const [fast, slow, receding, still] = rows[20].slice(i * 4, i * 4 + 4)
    assert(receding === 0 && still === 0 && fast >= slow)
    if (i > 0) assert(fast >= rows[20][4 * i - 4])
    if (i === 12) assert(fast < 0.25)
    if (i > 90) assert(fast === 1 && slow < 0.8)
    // The sampled point must lie on both the view ray and the cap.
    const [x, z, height, error] = rows[21].slice(i * 4, i * 4 + 4)
    assert(Math.abs(x - (i - 64) * 0.01 - (0.91 ** 2 + 0.41 ** 2) * height) < 1e-5)
    assert(Math.abs(2 * height + x * x - 1) < 1e-5 && Math.abs(z) < 1e-5)
    assert(error < 1e-6)
    const [wide, shoulder, small, pinned] = rows[22].slice(i * 4, i * 4 + 4)
    assert(Math.abs(wide - shoulder) < 1e-5)
    if (i === 0) assert(wide === 0 && small === 0 && pinned === 0)
    if (i > 0) assert(wide >= rows[22][4 * i - 4])
    if (i > 64) assert(wide <= 1 && wide > small && small > pinned && pinned > 0)
    const [pull, incoming, risingAgain, rotatedPull] = rows[23].slice(i * 4, i * 4 + 4)
    assert(pull === rotatedPull && incoming === 0 && risingAgain === 0)
    if (i === 0) assert.equal(pull, 0)
    if (i > 0) assert(pull >= rows[23][4 * i - 4])
    if (i > 25) assert.equal(pull, 1)
  }
  const margin = rows[14]
  for (let i = 0; i < margin.length; i += 4) {
    const [sand, wall, surge, flat] = margin.slice(i, i + 4)
    assert.equal(flat, 0)
    assert(surge >= wall)
    if (i === 4 * 12) assert(sand > 0.9 && wall > 0.9)
    if (i >= 4 * 46) assert(sand === 0 && wall === 0)
    if (i === 4 * 58) assert(surge > 0.4)
    if (i >= 4 * 109) assert.equal(surge, 0)
  }
  const [advance, flipped, rotated, ...quiet] = rows.slice(0, 10)
  const [rising, draining, foam, beads] = rows.slice(10)
  for (const row of [flipped, rotated, rising])
    assert(row.every((value, i) => Math.abs(value - advance[i]) < 1e-5))
  const roll = [...advance, ...rows[30]].filter((_, i) => i % 4 === 2)
  const peak = roll.indexOf(Math.max(...roll))
  assert(roll[peak] > 0.99 && peak >= 55 && peak <= 58)
  // Check a single convex outer face, a flat tangent at its crown
  // and a continuous descent on the water side.
  assert(advance[16 * 4] > 0.35 && advance[105 * 4] < -0.25)
  assert(advance[16 * 4 + 3] > 0.55 && Math.abs(advance[peak * 4]) < 0.02)
  assert(roll[28] > 0.84 && roll[28] < 0.89)
  for (let i = 1; i < roll.length; i++)
    assert(i <= peak ? roll[i] >= roll[i - 1] : roll[i] <= roll[i - 1])
  for (const row of [...quiet, draining, advance.slice(0, 4), rows[30].slice((170 - 128) * 4)])
    assert(row.every((value) => value === 0))
  const fringe = foam.filter((_, i) => i % 4 === 2)
  const front = fringe.indexOf(Math.max(...fringe))
  assert(front > 0 && front < peak && fringe[front] > 0.95 && fringe[110] < 0.36)
  for (let i = 0; i < foam.length; i += 4) {
    assert(foam[i] <= foam[i + 1] && foam[i + 1] <= foam[i + 2] && foam[i + 3] === 0)
  }
  assert(beads.every((v) => v >= 0 && v <= 1))
  assert(beads.some((v, i) => i % 4 === 0 && v > 0.7 && beads[i + 1] < 0.2))
  assert(beads.some((v, i) => i % 4 === 0 && Math.abs(v - beads[i + 2]) > 0.25))
  console.log('WebGPU swash verified, roll and bubble peaks in mm', peak + 0.5, front + 0.5)
}
