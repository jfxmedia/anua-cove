// Approximate the wetting envelope from the same train of waves a short time ago.
float recent = max(sw.x,shore.swell(p,Seconds-.92).x);
recent = max(recent,.89*shore.swell(p,Seconds-1.86).x);
recent = max(recent,.76*shore.swell(p,Seconds-2.89).x);
float wet = 1.-smoothstep(-.016,.11,Cm.z*.01 - recent);
float film = 1.-smoothstep(.004,.044,Cm.z*.01 - sw.x);
float grain = shore.noise(p*5.8);
Rough = lerp(.79,.35,wet) - .21*film;
return SandRGB*float3(1.53,1.55,1.56)*lerp(1.,.51,wet)*(.92+.16*grain);
