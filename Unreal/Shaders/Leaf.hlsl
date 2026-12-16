float vein = exp(-abs(St.x-.5)*43.);
float streak = sin(199.*St.x+St.y*4.)*.045;
float sunlight = .76+.18*sin(Cm.z*.057+Cm.x*.028)+.12*St.y;
float3 leaf = lerp(float3(.015,.13,.024),float3(.121,.266,.032),St.y);
return leaf*sunlight*(1.+streak)+float3(.13,.096,.014)*vein;
