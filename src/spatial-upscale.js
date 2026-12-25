// Adapted from Snapdragon GSR 1 (SGSR1) edge-direction GLSL at
// https://github.com/SnapdragonGameStudios/snapdragon-gsr/blob/d926f074bcb9d714e179f1ce0fcb9ee2eeb5074e/sgsr/v1/include/glsl/sgsr1_shader_mobile_edge_direction.frag
// Copyright (c) 2025, Qualcomm Innovation Center, Inc. All rights reserved.
// SPDX-License-Identifier: BSD-3-Clause
//
// Copyright (c) 2023, Qualcomm Innovation Center, Inc. All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions are met:
//
// 1. Redistributions of source code must retain the above copyright notice,
//    this list of conditions and the following disclaimer.
//
// 2. Redistributions in binary form must reproduce the above copyright notice,
//    this list of conditions and the following disclaimer in the documentation
//    and/or other materials provided with the distribution.
//
// 3. Neither the name of the copyright holder nor the names of its contributors
//    may be used to endorse or promote products derived from this software
//    without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
// AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
// IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
// ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
// LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
// CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
// SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
// INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
// CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
// ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
// POSSIBILITY OF SUCH DAMAGE.
//
// SPDX-License-Identifier: BSD-3-Clause
// The existing scene has compressed RGB radiance, not a luma channel.
// Use green as in the upstream RGBA mode. Saturated color and bright
// glints get a conservative correction; native-sized output bypasses it.
// No historical images or motion vectors: frame-local spatial processing.
export const spatialUpscale = `
float sgsrLanczos(float x){
 float a=x-4.;
 float b=x*a-a;
 return b*a*a;
}
vec2 sgsrWeight(float dx,float dy,float c,vec3 data){
 float across=dx*data.z+dy*data.y;
 float x=dx*dx+dy*dy+across*across*(clamp(c*c*data.x,0.,1.)*.7-1.);
 float w=sgsrLanczos(x);
 return vec2(w,w*c);
}
vec2 sgsrDirection(vec4 left,vec4 right){
 float a=right.x-left.z,b=right.w-left.y;
 vec2 v=vec2(a+b,a-b);
 return v*inversesqrt(dot(v,v)+.0000307574);
}
vec3 spatialReconstruct(vec3 c){
 vec2 pixel=coord/texelStep+vec2(-.5,.5);
 vec2 base=floor(pixel),p=fract(pixel);
 vec2 uv=base*texelStep;
 vec4 left=textureGather(source,uv,1);
 float vote=abs(left.z-left.y)+abs(c.g-left.y)+abs(c.g-left.z);
 if(vote<=8./255.)return c;
 uv.x+=texelStep.x;
 vec4 right=textureGather(source,uv+vec2(texelStep.x,0.),1);
 vec4 ud=vec4(textureGather(source,uv-vec2(0.,texelStep.y),1).wz,
              textureGather(source,uv+vec2(0.,texelStep.y),1).yx);
 float mean=(left.y+left.z+right.x+right.w)*.25;
 left-=vec4(mean);
 right-=vec4(mean);
 ud-=vec4(mean);
 float sum=dot(abs(left)+abs(right)+abs(ud),vec4(1.));
 float sd=10.14185/max(sum,1e-5);
 vec3 data=vec3(sd*sd,sgsrDirection(left,right));
 vec2 a=sgsrWeight(p.x,p.y+1.,ud.x,data);
 a+=sgsrWeight(p.x-1.,p.y+1.,ud.y,data);
 a+=sgsrWeight(p.x-1.,p.y-2.,ud.z,data);
 a+=sgsrWeight(p.x,p.y-2.,ud.w,data);
 a+=sgsrWeight(p.x+1.,p.y-1.,left.x,data);
 a+=sgsrWeight(p.x,p.y-1.,left.y,data);
 a+=sgsrWeight(p.x,p.y,left.z,data);
 a+=sgsrWeight(p.x+1.,p.y,left.w,data);
 a+=sgsrWeight(p.x-1.,p.y-1.,right.x,data);
 a+=sgsrWeight(p.x-2.,p.y-1.,right.y,data);
 a+=sgsrWeight(p.x-2.,p.y,right.z,data);
 a+=sgsrWeight(p.x-1.,p.y,right.w,data);
 if(abs(a.x)<.0001)return c;
 float lo=min(min(left.y,left.z),min(right.x,right.w));
 float hi=max(max(left.y,left.z),max(right.x,right.w));
 float delta=clamp(1.6*a.y/a.x,lo,hi)-(c.g-mean);
 // Unlike LDR SGSR1 output, code value near 1 is an HDR highlight.
 // Limit the green-derived correction before decoding the radiance curve.
 float cap=min(16./255.,.45*(1.-max(max(c.r,c.g),c.b)));
 return clamp(c+clamp(delta,-cap,cap),0.,1.);
}
`
