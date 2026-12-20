import assert from 'node:assert/strict'
import { readProfiles } from './gpu-profile.mjs'
import { bubblePatchGLSL, filmBlendGLSL } from '../src/foam-relief.js'
import { lipLiftGLSL, swashFrontGLSL } from '../src/swash-front.js'
import { shoreRayGLSL } from '../src/shore-light.js'
import { lipFoamGLSL } from '../src/spilling.js'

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
    ${lipFoamGLSL}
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
      if(k==7)dx*=100.;
      // Weak current at a coarse shoreline, rising or draining.
      if(k==10||k==11)v=vec2(-.04,0.);
      float rise=k==10?.09:(k==11?-.09:0.);
      float inflow;
      vec4 toe=swashFront(dx,dy,h,k==8?0.:h,v,rise,k==9?0.:1.,.5,0.,inflow);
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
        // A wave moves 32 mm over water already 16 cm deep.
        float x=float(i)*.001;
        vec2 slope=vec2(-.3,0.);
        value=vec4(breakerFoot(vec2(.3*(.048-x),.3),slope,v,.0,.16),
                   breakerFoot(vec2(.3*(.080-x),.3),slope,v,.0,.16));
      }
      if(k==15){
        vec2 g=vec2(.16,0.);
        value=vec4(breakerFoot(vec2(.01,-.3),g,v,.0,.16).y,
                   breakerFoot(vec2(.01,.3),g,v,.0,1.).y,
                   breakerFoot(vec2(0.),g,v,1.,.024).y,
                   breakerFoot(vec2(0.),g,-v,1.,.024).y);
      }
      if(k==16){
        float m=(float(i)+.5)*.001;
        value=vec4(poolMargin(m*.15,.15,m*.22,0.,0.),
                   poolMargin(.12,0.,m,1.,0.),
                   poolMargin(.12,0.,m,1.,1.),
                   poolMargin(.003,0.,m,0.,1.));
      }
      if(k==17){
        float d=float(i)*.004-.16;
        value=vec4(rollerAir(d,.05,1.,1.,.002),rollerAir(d,.8,.1,.2,.002),
                   rollerAir(d,.8,1.,1.,.002),rollerAir(d,.8,1.,1.,.04));
      }
      if(k==18){
        float s=float(i)/127.;
        value=vec4(lipFoam(s,.0,1.,.75),lipFoam(s,.9,1.,.75),
                   lipFoam(s,.0,.0,.0),crestAir(vec2(.11,.06),.25,1.,1.));
      }
      if(k==19){
        value=vec4(crestAir(vec2(.11,.06),1.,1.,1.),crestAir(vec2(.11,-.2),.25,1.,1.),
                   crestAir(vec2(.11,.65),.25,1.,1.),crestAir(vec2(.11,.06),.25,0.,0.));
      }
      if(k==20){
        // Traverse a window and its wall on a breaking and a spent sheet.
        float rank=5.*float(i)/127.-2.5;
        value=vec4(perforatedFilm(.76,rank,.009),perforatedFilm(.24,rank,.009));
      }
      if(k==21){
        // Dry ground and clear water stay clear even at a strong knot.
        value=vec4(filmPacking(.0,.03,0.,0.,0.),filmPacking(.9,.0,1.,1.,1.),
                   perforatedFilm(0.,2.5,.009));
      }
      if(k==22){
        // Holding the tracer fixed, vary the water column, then the impact.
        float f=float(i)/127.;
        value=vec4(filmPacking(.16,.04*f,0.,0.,0.),filmPacking(.16,.04,f,0.,0.),
                   filmPacking(.16,.04,0.,.72,f),filmPacking(.16,.04,0.,0.,0.));
      }
      if(k==23){
        // One rising face crosses foam on a return current. Reverse
        // both vectors together, then follow the wave at its own speed.
        float rise=float(i)*.001;
        vec2 slope=vec2(-.2,0.);
        value=vec4(filmExposure(1.,rise,slope,v),
                   filmExposure(1.,rise,-slope,-v),
                   filmExposure(1.,rise,slope,vec2(rise/.2,0.)),
                   filmExposure(1.,-rise,slope,v));
      }
      if(k==24){
        // Only the millimetre caps are unresolved at 9 mm per pixel.
        float pixel=.08*float(i)/127.;
        value=vec4(perforatedFilm(.36,-1.4,pixel),perforatedFilm(.36,1.4,pixel));
      }
      if(k==25){
        // At the same point on the lip, change the feeding depth,
        // then slow, reverse or stop the current with the tip held.
        dx.z=.000002*float(i);
        swashFront(dx,dy,.003,.003,v,0.,1.,.5,0.,value.x);
        swashFront(dx,dy,.003,.003,.5*v,0.,1.,.5,0.,value.y);
        swashFront(dx,dy,.003,.003,-v,0.,1.,.5,1.,value.z);
        swashFront(dx,dy,.003,.003,vec2(0.),0.,1.,.5,1.,value.w);
      }
      if(k==26){
        // A resolved cap with radius 7 mm, viewed down its diameter.
        float u=(float(i)-64.)*.01;
        vec4 bead=vec4(.5+.5*u,.5,.5*(1.-u*u),.6);
        vec4 seen=viewedBubble(bead,normalize(vec3(.91,1.,-.41)),1.);
        vec4 top=viewedBubble(bead,vec3(0.,1.,0.),1.);
        vec4 far=viewedBubble(bead,vec3(1.,0.,0.),0.);
        value=vec4(seen.rg*2.-1.,seen.b,length(top-bead)+length(far-bead));
      }
      if(k==27){
        // Sweep from wet to dry. A cap drains as a unit even though
        // the shoulder is lower than the centre. Keep hollow beads longer.
        float film=1.-float(i)/127.;
        vec4 wide=vec4(.5,.5,.25,.6);
        vec4 edge=vec4(.9,.5,.09,.6);
        vec4 small=vec4(.5,.5,.08,.6);
        value=vec4(capDrain(wide,film,0.),capDrain(edge,film,0.),
                   capDrain(small,film,0.),capDrain(wide,film,1.));
      }
      if(k==28 || k==29){
        vec2 current=vec2(.002*float(i),0.);
        vec2 deeper=vec2(.10,0.);
        if(k==28)value=vec4(returnPull(current,deeper,-.015,.006,.06),
                            returnPull(-current,deeper,-.015,.006,.06),
                            returnPull(current,deeper,.015,.006,.06),
                            returnPull(-current.yx,-deeper.yx,-.015,.006,.06));
        else value=vec4(returnPull(current,deeper,-.015,.006,0.),
                        returnPull(current,deeper,-.015,.0,.06),
                        returnPull(current,deeper,-.015,.03,.06),
                        returnPull(current,deeper.yx,-.015,.006,.06));
      }
      if(k==30){
        float phase=float(i)/127.;
        vec4 a=vec4(.1,.4,.25,.7);
        vec4 b=vec4(.9,.6,.75,.7);
        vec4 gone=vec4(b.xyz,.04);
        value=vec4(filmGain(phase,vec2(0.)),filmGain(phase,vec2(.1)),
                   exposedCap(a,b,phase,0.).b,exposedCap(a,gone,phase,0.).b);
      }
      if(k==31){
        float bias=mix(-.31,.47,float(i)/127.);
        value=vec4(meanFilm(bias,0.),meanFilm(bias,.33));
      }
      if(k==32){
        float d=float(i)*.001;
        value=vec4(lipLift(d,.25,.11),lipLift(d,.0,.11),
                   lipLift(d,.25,-.11),lipLift(d,.25,.0));
      }
      if(k==33){
        float d=float(i)*.001;
        // Moving the sun from east to west has to reverse the sampled
        // offset. A crest adds its air path even at the waterline.
        vec3 sun=vec3(.6,.8,0.);
        value=vec4(shoreRay(sun,d,.0).x,shoreRay(sun,d,.012).x,
                   shoreRay(vec3(-.6,.8,0.),d,.012).x,shoreRay(sun,d,.012).y);
      }
      if(k==34){
        float f=float(i)/127.;
        vec2 openCell=perforatedFilm(.48,-1.5,.003);
        vec2 wall=perforatedFilm(.48,1.5,.003);
        value=vec4(filmTransmission(openCell.x,.48,0.,f,.8),
                   filmTransmission(wall.x,.48,0.,f,.8),
                   filmTransmission(wall.x,.48,.8,f,.8),
                   filmTransmission(wall.x,.48,.8,f,0.));
      }
      samples[128*k+i]=value;
    }`
  const rows = await readProfiles(page, shader, 35)
  assert(rows[29].every((v) => v === 0))
  assert(rows[21].every((v) => v === 0))
  for (let i = 0; i < 128; i++) {
    const [lip, dryAir, ebb, stall] = rows[32].slice(i * 4, i * 4 + 4)
    const [bed, raised, opposite, along] = rows[33].slice(i * 4, i * 4 + 4)
    assert(Math.abs(bed - i * .0006 / Math.sqrt(1.333 ** 2 - .36)) < 1e-6)
    assert(Math.abs(raised - bed - .009) < 1e-6 && raised === -opposite && along === 0)
    const [hole, litWall, packed, dark] = rows[34].slice(i * 4, i * 4 + 4)
    assert(hole === 1 && dark === 1)
    if (i === 0) assert(litWall === 1 && packed === 1)
    else assert(packed > 0 && packed < litWall && litWall < hole)
    assert(dryAir === 0 && ebb === 0 && stall === 0)
    assert(lip >= 0 && lip <= 0.011001 && lip <= i * 0.000521)
    if (i <= 4 || i >= 52) assert.equal(lip, 0)
    if (i === 20) assert(Math.abs(lip - 0.0104) < 1e-6)
    const [stillGain, movingGain, livePeak, afterPop] = rows[30].slice(i * 4, i * 4 + 4)
    assert.equal(stillGain, 1)
    if (i === 64) assert(movingGain > 1.41 && livePeak === 0.75 && afterPop === 0.25)
    if (i === 0 || i === 127) assert.equal(livePeak, i ? 0.75 : 0.25)
    const [sheet, edge, lowSheet, lowEdge] = rows[31].slice(i * 4, i * 4 + 4)
    assert(sheet > 0 && sheet < lowSheet && lowSheet < 1)
    assert(edge > 0 && edge < lowEdge && lowEdge < 1.33)
    if (i) assert(sheet >= rows[31][i * 4 - 4])
    const [wet, crown, drained, thin] = rows[20].slice(i * 4, i * 4 + 4)
    assert(wet >= drained && crown >= thin && wet >= crown && drained >= thin)
    if (i < 25) assert(wet === 0 && crown === 0)
    if (i === 64) assert(wet === 1 && crown > 0.3 && drained === 0)
    if (i > 118) assert(thin === 1 && wet === 1)
    const [depth, impact, raft, spent] = rows[22].slice(i * 4, i * 4 + 4)
    assert(depth <= spent && spent <= impact && raft > spent)
    if (!i) assert(depth === 0 && impact === spent)
    if (i) for (let j = 0; j < 3; j++) assert(rows[22][4 * i + j] >= rows[22][4 * i + j - 4])
    if (i === 127) assert(impact > 0.9 && raft > 0.7)
    const [caught, reversed, riding, returnFlow] = rows[23].slice(i * 4, i * 4 + 4)
    assert.equal(caught, reversed)
    assert(riding === 1 && returnFlow === 1)
    if (i <= 12) assert.equal(caught, 1)
    if (i >= 95) assert.equal(caught, 0)
    if (i > 0) assert(caught <= rows[23][4 * i - 4])
    const [opening, hollow, wall, ridge] = rows[24].slice(i * 4, i * 4 + 4)
    if (i <= 15) assert(opening === 0 && hollow === 0 && wall === 1 && ridge > 0.75)
    if (i >= 100) assert(Math.abs(opening - 0.36) < 1e-5 && Math.abs(wall - opening) < 1e-5)
    const [fast, slow, receding, still] = rows[25].slice(i * 4, i * 4 + 4)
    assert(receding === 0 && still === 0 && fast >= slow)
    if (i > 0) assert(fast >= rows[25][4 * i - 4])
    if (i === 12) assert(fast < 0.25)
    if (i > 90) assert(fast === 1 && slow < 0.8)
    // The sampled point must lie on both the view ray and the cap.
    const [x, z, height, error] = rows[26].slice(i * 4, i * 4 + 4)
    assert(Math.abs(x - (i - 64) * 0.01 - (0.91 ** 2 + 0.41 ** 2) * height) < 1e-5)
    assert(Math.abs(2 * height + x * x - 1) < 1e-5 && Math.abs(z) < 1e-5)
    assert(error < 1e-6)
    const [wide, shoulder, small, pinned] = rows[27].slice(i * 4, i * 4 + 4)
    assert(Math.abs(wide - shoulder) < 1e-5)
    if (i === 0) assert(wide === 0 && small === 0 && pinned === 0)
    if (i > 0) assert(wide >= rows[27][4 * i - 4])
    if (i > 64) assert(wide <= 1 && wide > small && small > pinned && pinned > 0)
    const [pull, incoming, risingAgain, rotatedPull] = rows[28].slice(i * 4, i * 4 + 4)
    assert(pull === rotatedPull && incoming === 0 && risingAgain === 0)
    if (i === 0) assert.equal(pull, 0)
    if (i > 0) assert(pull >= rows[28][4 * i - 4])
    if (i > 25) assert.equal(pull, 1)
  }
  // Air forms on the upper turn before the lip drops. The high point
  // moves back as the curl folds. Keep the underside and calm gaps clear.
  assert(rows[19].every((v) => v === 0))
  for (let i = 0; i < 128; i++) {
    const [early, folded, gap, surface] = rows[18].slice(i * 4, i * 4 + 4)
    assert(gap === 0 && surface > 0.95)
    if (i === 44) assert(early > 0.8)
    if (i === 21) assert(folded > 0.75 && early < 0.15)
    if (i >= 90) assert(early === 0 && folded === 0)
  }
  for (let i = 0; i < 128; i++) {
    const [calm, gap, spill, distant] = rows[17].slice(i * 4, i * 4 + 4)
    assert(calm === 0 && gap === 0)
    if (i === 63) assert(spill > .95 && distant > .6 && distant < spill)
    if (i <= 40) assert(spill < .08)
    if (i < 25 || i > 111) assert(spill === 0 && distant === 0)
  }
  const margin = rows[16]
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
  const [rising, draining, foam, beads, roller, limits] = rows.slice(10)
  for (const row of [flipped, rotated, rising])
    assert(row.every((value, i) => Math.abs(value - advance[i]) < 1e-5))
  const roll = advance.filter((_, i) => i % 4 === 2)
  const peak = roll.indexOf(Math.max(...roll))
  assert(roll[peak] > 0.99 && peak >= 24 && peak <= 29)
  assert(advance[16 * 4] > 0.09 && advance[52 * 4] < -0.07)
  assert(advance[16 * 4 + 3] > 0.35)
  for (const row of [...quiet, draining, advance.slice(0, 4), advance.slice(80 * 4), foam.slice(80 * 4)])
    assert(row.every((value) => value === 0))
  const fringe = foam.filter((_, i) => i % 4 === 2)
  const front = fringe.indexOf(Math.max(...fringe))
  assert(front > 0 && front < peak && fringe[front] > 0.95 && fringe[60] < 0.36)
  for (let i = 0; i < foam.length; i += 4) {
    assert(foam[i] <= foam[i + 1] && foam[i + 1] <= foam[i + 2] && foam[i + 3] === 0)
  }
  assert(beads.every((v) => v >= 0 && v <= 1))
  assert(beads.some((v, i) => i % 4 === 0 && v > 0.7 && beads[i + 1] < 0.2))
  assert(beads.some((v, i) => i % 4 === 0 && Math.abs(v - beads[i + 2]) > 0.25))
  const crossing = (offset) => roller.findIndex((v, i) => i % 4 === offset && v < 0) >> 2
  assert.equal(crossing(2) - crossing(0), 32)
  assert(roller.every((v, i) => i % 2 === 0 || v === 1))
  assert.deepEqual(limits.slice(0, 4), [0, 0, 1, 0])
  console.log('WebGPU swash verified, roll and bubble peaks in mm', peak + 0.5, front + 0.5)
}
