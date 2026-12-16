// Use the actual vertex-displaced surface, then add short crossed capillary waves.
float3 surface = cross(ddy(Cm.xyz), ddx(Cm.xyz));
surface *= (surface.z < 0.) ? -1. : 1.;
float2 slope = surface.xy/max(1.e-6,surface.z);
float2 local = p + .043*sin(float2(2.9,4.3)*p.yx + Seconds*.8);
slope += .028*sin(12.2*local.yx + 7.2*local - float2(5.7,4.2)*Seconds)
       + .019*cos(27.3*local - 4.8*local.yx + Seconds*7.)
       + .012*sin(57.8*local.yx + 19.2*local - Seconds*11.);
float bedRipple = .012*sin(p.x*2.3+p.y)*cos(p.y*2.);
float h = max(0., Cm.z*.01 + .086*d - bedRipple);
float face = smoothstep(.48,1.,cos(sw.y-.25));
float wash = (1.-smoothstep(.015,.15,h))*smoothstep(.0,.025,h);
float2 drift = p + float2(.08*cos(sw.y), .47*sin(sw.y)+.11*sin(.83*Seconds+.8*p.x));
float advect = shore.noise(drift*2.5+Seconds*.11);
float patches = .56*advect + .29*shore.noise(drift*8.) + .15*shore.noise(drift*36.);
float activity = sw.z*(.9*face+.27*smoothstep(-.3,.87,cos(sw.y-1.1))) + wash*(.25+.6*sw.z);
float foam = smoothstep(.55,.86,patches+.47*activity)*saturate(1.7*activity);
float2 cells = drift*22.+advect;
float nearDetail = 1.-smoothstep(.22,1.1,length(fwidth(cells)));
float filaments = 1.-smoothstep(.04,.23,shore.lace(cells));
foam *= lerp(.73, .22+.78*filaments, nearDetail);
foam = saturate(foam);
NormalWS = normalize(float3(slope,1.));
Rough = lerp(.071+.046*advect,.56,foam);
Cover = .014+.95*foam;
// Single Layer Water coefficients in inverse centimetres. Red attenuates first.
Scatter = float3(.00032,.0019,.00215) + foam*.012;
Absorb = float3(.009,.0021,.00118);
float2 rays = p*3.3 + .35*sin(p.yx*4.+Seconds) + slope*2.;
float beam = abs(sin(rays.x + Seconds*.71)+sin(rays.y - Seconds*.53));
float glints = (1.-smoothstep(0.,.18,beam))*exp(-.52*h)*smoothstep(.04,.32,h);
Behind = float3(.97,1.,1.)*(1.+.48*glints);
return lerp(float3(.006,.043,.052),float3(.83,.91,.88),foam);
